import type { JSX, ReactNode } from "react";
import { LoaderCircle } from "lucide-react";

interface SubmitButtonProps {
  pending: boolean;
  pendingLabel: string;
  children: ReactNode;
}

// High-contrast primary button; while pending it is disabled and shows a spinner with its own label.
export function SubmitButton({ pending, pendingLabel, children }: SubmitButtonProps): JSX.Element {
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className="mt-2 flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-[var(--auth-primary)] text-sm font-medium text-[var(--auth-primary-text)] outline-none transition-[background-color,transform,opacity] duration-150 hover:bg-[var(--auth-primary-hover)] focus-visible:ring-4 focus-visible:ring-[var(--auth-ring)] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-70 motion-reduce:transition-none motion-reduce:active:scale-100"
    >
      {pending && <LoaderCircle aria-hidden className="h-4 w-4 animate-spin motion-reduce:animate-none" />}
      {pending ? pendingLabel : children}
    </button>
  );
}
