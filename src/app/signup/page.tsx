"use client";

import Link from "next/link";
import { useActionState } from "react";
import { signUpAction, type SignUpState } from "@/app/actions/sign-up";
import { SignUpForm } from "@/components/auth/sign-up-form";

const IDLE: SignUpState = { status: "idle", message: "" };

export default function SignUpPage() {
  const [state, action, pending] = useActionState(signUpAction, IDLE);
  return (
    <main className="flex min-h-screen items-center justify-center">
      <div className="flex flex-col items-center gap-4 rounded-3xl border border-[var(--zinc)] bg-[var(--background1)] px-24 py-12 shadow-md">
        <h1 className="text-2xl font-semibold">Criar conta</h1>
        {state.status === "accepted" ? (
          <p role="status" className="max-w-xs text-center text-sm">
            {state.message}
          </p>
        ) : (
          <SignUpForm state={state} action={action} pending={pending} />
        )}
        <Link href="/signin" className="text-sm underline">
          Já tenho conta: entrar
        </Link>
      </div>
    </main>
  );
}
