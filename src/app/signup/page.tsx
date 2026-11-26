"use client";

import Link from "next/link";
import { useActionState, type JSX } from "react";
import { CircleCheck } from "lucide-react";
import { signUpAction, type SignUpState } from "@/app/actions/sign-up";
import { AuthShell } from "@/components/auth/auth-shell";
import { SignUpForm } from "@/components/auth/sign-up-form";

const IDLE: SignUpState = { status: "idle", message: "" };

const FOOTER = (
  <>
    Já tem conta?{" "}
    <Link href="/signin" className="font-medium text-[var(--auth-text)] underline-offset-4 transition-colors hover:underline">
      Entrar
    </Link>
  </>
);

function Accepted({ message }: { message: string }): JSX.Element {
  return (
    <div role="status" className="flex flex-col items-center gap-3 py-2 text-center duration-300 animate-in fade-in motion-reduce:animate-none">
      <CircleCheck aria-hidden className="h-8 w-8 text-[var(--auth-success)]" strokeWidth={1.5} />
      <p className="text-sm leading-6">{message}</p>
    </div>
  );
}

export default function SignUpPage(): JSX.Element {
  const [state, action, pending] = useActionState(signUpAction, IDLE);
  return (
    <AuthShell title="Criar conta" subtitle="Comece a organizar suas finanças." footer={FOOTER}>
      {state.status === "accepted" ? <Accepted message={state.message} /> : <SignUpForm state={state} action={action} pending={pending} />}
    </AuthShell>
  );
}
