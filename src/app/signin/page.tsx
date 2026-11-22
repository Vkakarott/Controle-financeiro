"use client";

import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { signIn } from "next-auth/react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";

const schema = z.object({
  email: z.email("E-mail inválido."),
  password: z.string().min(1, "Digite a senha."),
});

type SignInForm = z.infer<typeof schema>;

// The only failure message: the server answers a refused attempt (attempt limit) exactly like a
// wrong password, so the page cannot tell them apart either.
const SIGN_IN_FAILED = "E-mail ou senha incorretos.";

export default function SignInPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInForm>({ resolver: zodResolver(schema) });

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

  return (
    <main className="flex min-h-screen items-center justify-center">
      <div className="flex flex-col items-center rounded-3xl border border-[var(--zinc)] bg-[var(--background1)] px-24 py-12 shadow-md">
        <h1 className="mb-7 text-2xl font-semibold">Entrar</h1>
        <form onSubmit={handleSubmit(onSubmit)} className="flex flex-col" noValidate>
          <input
            type="email"
            placeholder="E-mail"
            autoComplete="username"
            {...register("email")}
            className="rounded-md border border-[var(--zinc)] bg-transparent px-4 py-2 shadow-md"
          />
          {errors.email && <p className="text-xs text-[var(--text-error)]">{errors.email.message}</p>}
          <input
            type="password"
            placeholder="Senha"
            autoComplete="current-password"
            {...register("password")}
            className="mt-4 rounded-md border border-[var(--zinc)] bg-transparent px-4 py-2 shadow-md"
          />
          {errors.password && <p className="text-xs text-[var(--text-error)]">{errors.password.message}</p>}
          {error && <p className="mt-2 text-xs text-[var(--text-error)]">{error}</p>}
          <button
            type="submit"
            disabled={isSubmitting}
            className="my-4 rounded bg-[var(--primary-color)] py-1 text-[var(--zinc)] disabled:opacity-60"
          >
            Entrar
          </button>
        </form>
        <Link href="/signup" className="text-sm underline">
          Criar conta
        </Link>
      </div>
    </main>
  );
}
