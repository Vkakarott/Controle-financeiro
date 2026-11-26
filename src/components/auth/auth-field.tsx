import type { ComponentPropsWithRef, JSX } from "react";
import { cn } from "@/lib/utils";

interface AuthFieldProps extends ComponentPropsWithRef<"input"> {
  id: string;
  label: string;
  hint?: string;
  error?: string;
}

const INPUT =
  "h-10 w-full rounded-lg border bg-[var(--auth-input)] px-3 text-sm text-[var(--auth-text)] outline-none transition-[border-color,box-shadow] duration-150 placeholder:text-[var(--auth-muted)] placeholder:opacity-60 hover:border-[var(--auth-border-strong)] focus-visible:border-[var(--auth-border-strong)] focus-visible:ring-4 focus-visible:ring-[var(--auth-ring)] disabled:opacity-50 motion-reduce:transition-none";

// Labelled input with an optional hint and error, both announced through aria-describedby.
export function AuthField({ id, label, hint, error, className, ...input }: AuthFieldProps): JSX.Element {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={error ? true : undefined}
        aria-describedby={[hintId, errorId].filter(Boolean).join(" ") || undefined}
        className={cn(INPUT, error ? "border-[var(--auth-error)]" : "border-[var(--auth-border)]", className)}
        {...input}
      />
      {hint && !error && (
        <p id={hintId} className="text-xs text-[var(--auth-muted)]">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="text-xs text-[var(--auth-error)]">
          {error}
        </p>
      )}
    </div>
  );
}
