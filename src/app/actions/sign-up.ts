"use server";

import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { clientIp } from "@/server/auth/client-ip";
import { SIGN_UP_ACCEPTED_MESSAGE, signUp } from "@/server/auth/sign-up";
import { getEnv } from "@/server/env";
import { logger } from "@/server/logger";

export interface SignUpState {
  status: "idle" | "accepted" | "error";
  message: string;
}

const field = (form: FormData, name: string): string => {
  const value = form.get(name);
  return typeof value === "string" ? value : "";
};

// Public: there is no session to check. The service limits attempts and never says whether the
// e-mail already had an account.
export async function signUpAction(_: SignUpState, form: FormData): Promise<SignUpState> {
  const input = { name: field(form, "name"), email: field(form, "email"), password: field(form, "password") };
  try {
    const ip = clientIp(await headers(), getEnv().TRUSTED_PROXY_HOPS);
    const outcome = await signUp(prisma, input, ip, new Date());
    if (outcome.status === "invalid") return { status: "error", message: outcome.message };
    return { status: "accepted", message: SIGN_UP_ACCEPTED_MESSAGE };
  } catch (error) {
    logger.error({ name: error instanceof Error ? error.name : "unknown" }, "sign-up failed");
    return { status: "error", message: "Não foi possível concluir agora. Tente de novo." };
  }
}
