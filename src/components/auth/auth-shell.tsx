import type { JSX, ReactNode } from "react";
import { Wallet } from "lucide-react";

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  footer: ReactNode;
}

// Full-screen frame shared by the sign-in and sign-up pages: brand, a narrow card and a footer link.
export function AuthShell({ title, subtitle, children, footer }: AuthShellProps): JSX.Element {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-[var(--auth-bg)] px-4 py-16 text-[var(--auth-text)]">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-[420px] bg-[radial-gradient(ellipse_at_top,var(--auth-glow),transparent_70%)]" />
      <div className="relative w-full max-w-[380px] duration-500 animate-in fade-in slide-in-from-bottom-2 motion-reduce:animate-none">
        <div className="mb-8 flex flex-col items-center text-center">
          <span className="mb-6 flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--auth-border)] bg-[var(--auth-surface)]">
            <Wallet aria-hidden className="h-5 w-5" strokeWidth={1.75} />
          </span>
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          <p className="mt-2 text-sm text-[var(--auth-muted)]">{subtitle}</p>
        </div>
        <div className="rounded-2xl border border-[var(--auth-border)] bg-[var(--auth-surface)] p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_-12px_rgba(0,0,0,0.25)] sm:p-8">
          {children}
        </div>
        <p className="mt-6 text-center text-sm text-[var(--auth-muted)]">{footer}</p>
      </div>
    </main>
  );
}
