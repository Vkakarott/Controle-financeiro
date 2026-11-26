import type { JSX } from "react";
import type { SignUpState } from "@/app/actions/sign-up";
import { AuthField } from "./auth-field";
import { FormAlert } from "./form-alert";
import { SubmitButton } from "./submit-button";

export function SignUpForm({ state, action, pending }: { state: SignUpState; action: (form: FormData) => void; pending: boolean }): JSX.Element {
  return (
    <form action={action} className="flex flex-col gap-4">
      <AuthField id="signup-name" label="Nome" name="name" type="text" autoComplete="name" required maxLength={100} />
      <AuthField id="signup-email" label="E-mail" name="email" type="email" placeholder="voce@exemplo.com" autoComplete="username" required />
      <AuthField id="signup-password" label="Senha" name="password" type="password" hint="Use 12 caracteres ou mais." autoComplete="new-password" required minLength={12} />
      {state.status === "error" && <FormAlert message={state.message} />}
      <SubmitButton pending={pending} pendingLabel="Criando conta…">
        Criar conta
      </SubmitButton>
    </form>
  );
}
