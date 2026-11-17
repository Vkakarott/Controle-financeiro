// Error code shared by the server (src/auth.ts) and the sign-in page.
export const TOO_MANY_ATTEMPTS = "too_many_attempts";

export function signInErrorMessage(code: string | undefined): string {
  if (code === TOO_MANY_ATTEMPTS) return "Muitas tentativas de entrada. Aguarde alguns minutos e tente de novo.";
  return "E-mail ou senha incorretos.";
}
