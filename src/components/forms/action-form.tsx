"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { IDLE, nextOperation, type ActionState } from "@/lib/action-state";
import { cn } from "@/lib/utils";

type FormAction = (state: ActionState, form: FormData) => Promise<ActionState>;

interface ActionFormProps {
  action: FormAction;
  submitLabel: string;
  children?: ReactNode;
  className?: string;
  resetOnSuccess?: boolean;
  onSuccess?: () => void;
  variant?: "primary" | "danger" | "subtle";
}

const newKey = (): string => crypto.randomUUID();

// Every submission carries an idempotency key. A retry of the same submission (double click,
// flaky network) reuses it, so the command runs once; after a success the form gets a new key.
export function ActionForm({ action, submitLabel, children, className, resetOnSuccess = true, onSuccess, variant = "primary" }: ActionFormProps) {
  const [state, formAction] = useActionState(action, IDLE);
  const [operation, setOperation] = useState(() => ({ nonce: state.nonce, key: newKey() }));
  const formRef = useRef<HTMLFormElement>(null);

  // A new success (new nonce) starts a new operation; computed during render, not in an effect.
  const next = nextOperation(operation, state, newKey);
  if (next !== operation) setOperation(next);

  useEffect(() => {
    if (state.status !== "ok") return;
    if (resetOnSuccess) formRef.current?.reset();
    onSuccess?.();
  }, [state.nonce, state.status, resetOnSuccess, onSuccess]);

  return (
    <form ref={formRef} action={formAction} className={cn("flex flex-col gap-3", className)}>
      <input type="hidden" name="idempotencyKey" value={operation.key} />
      {children}
      <div className="flex items-center gap-3">
        <SubmitButton label={submitLabel} variant={variant} />
        <Feedback state={state} />
      </div>
    </form>
  );
}

const VARIANTS = {
  primary: "bg-blue-600 text-white hover:bg-blue-700",
  danger: "bg-red-600 text-white hover:bg-red-700",
  subtle: "border border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800",
};

function SubmitButton({ label, variant }: { label: string; variant: keyof typeof VARIANTS }) {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className={cn("rounded-md px-3 py-1.5 text-sm font-medium disabled:opacity-60", VARIANTS[variant])}>
      {pending ? "Enviando..." : label}
    </button>
  );
}

function Feedback({ state }: { state: ActionState }) {
  if (!state.message) return null;
  const tone = state.status === "error" ? "text-red-600 dark:text-red-400" : "text-emerald-700 dark:text-emerald-400";
  return (
    <p role={state.status === "error" ? "alert" : "status"} className={cn("text-sm", tone)}>
      {state.message}
    </p>
  );
}
