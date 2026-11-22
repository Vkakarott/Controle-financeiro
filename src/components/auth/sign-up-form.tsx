import type { SignUpState } from "@/app/actions/sign-up";

const INPUT = "rounded-md border border-[var(--zinc)] bg-transparent px-4 py-2 shadow-md";

export function SignUpForm({ state, action, pending }: { state: SignUpState; action: (form: FormData) => void; pending: boolean }) {
  return (
    <form action={action} className="flex w-72 flex-col gap-4">
      <input name="name" type="text" placeholder="Nome" autoComplete="name" required maxLength={100} className={INPUT} />
      <input name="email" type="email" placeholder="E-mail" autoComplete="username" required className={INPUT} />
      <input name="password" type="password" placeholder="Senha (12 caracteres ou mais)" autoComplete="new-password" required minLength={12} className={INPUT} />
      {state.status === "error" && (
        <p role="alert" className="text-xs text-[var(--text-error)]">
          {state.message}
        </p>
      )}
      <button type="submit" disabled={pending} className="rounded bg-[var(--primary-color)] py-1 text-[var(--zinc)] disabled:opacity-60">
        Criar conta
      </button>
    </form>
  );
}

