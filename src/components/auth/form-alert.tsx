import type { JSX } from "react";
import { CircleAlert } from "lucide-react";

// Form-level error, announced to screen readers as soon as it appears.
export function FormAlert({ message }: { message: string }): JSX.Element {
  return (
    <p
      role="alert"
      className="flex items-start gap-2 rounded-lg border border-[var(--auth-error-border)] bg-[var(--auth-error-bg)] px-3 py-2.5 text-xs leading-5 text-[var(--auth-error)] duration-200 animate-in fade-in motion-reduce:animate-none"
    >
      <CircleAlert aria-hidden className="mt-0.5 h-3.5 w-3.5 shrink-0" />
      <span>{message}</span>
    </p>
  );
}
