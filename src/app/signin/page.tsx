"use client";

import Link from "next/link";
import { useState, type JSX } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AuthShell } from "@/components/auth/auth-shell";
import { AuthField } from "@/components/auth/auth-field";
import { FormAlert } from "@/components/auth/form-alert";
import { SubmitButton } from "@/components/auth/submit-button";

const schema = z.object({
  email: z.email("E-mail inválido."),
  password: z.string().min(1, "Digite a senha."),
});

type SignInForm = z.infer<typeof schema>;

// The only failure message: the server answers a refused attempt (attempt limit) exactly like a
// wrong password, so the page cannot tell them apart either.
const SIGN_IN_FAILED = "E-mail ou senha incorretos.";

function useSignIn() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const form = useForm<SignInForm>({ resolver: zodResolver(schema) });

  const onSubmit = async (data: SignInForm) => {
    setError(null);
    const result = await signIn("credentials", { redirect: false, ...data });

    if (result?.error) {
      setError(SIGN_IN_FAILED);
      return;
    }
    router.push("/");
    router.refresh();
  };

  return { form, error, onSubmit: form.handleSubmit(onSubmit) };
}

const FOOTER = (
  <>
    Não tem conta?{" "}
    <Link href="/signup" className="font-medium text-[var(--auth-text)] underline-offset-4 transition-colors hover:underline">
      Criar conta
    </Link>
  </>
);

export default function SignInPage(): JSX.Element {
  const { form, error, onSubmit } = useSignIn();
  const { register, formState: { errors, isSubmitting } } = form;

  return (
    <AuthShell title="Entrar" subtitle="Acesse seu controle financeiro." footer={FOOTER}>
      <form onSubmit={onSubmit} className="flex flex-col gap-4" noValidate>
        <AuthField id="signin-email" label="E-mail" type="email" placeholder="voce@exemplo.com" autoComplete="username" error={errors.email?.message} {...register("email")} />
        <AuthField id="signin-password" label="Senha" type="password" autoComplete="current-password" error={errors.password?.message} {...register("password")} />
        {error && <FormAlert message={error} />}
        <SubmitButton pending={isSubmitting} pendingLabel="Entrando…">
          Entrar
        </SubmitButton>
      </form>
    </AuthShell>
  );
}
