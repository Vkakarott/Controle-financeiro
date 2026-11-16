import type { Result } from "@/domain/result";
import type { ActionState } from "@/lib/action-state";
import { logger } from "@/server/logger";

const failure = (message: string): ActionState => ({ status: "error", message, nonce: 0 });

export interface PerformInput<I, T> {
  authenticated: boolean;
  form: FormData;
  parse: (form: FormData) => Result<I>;
  execute: (key: string, input: I) => Promise<Result<T>>;
  success: string;
}

// Session check, idempotency key, parsing and execution, with every outcome turned into a message.
// Unexpected errors are logged and shown generically: details stay on the server.
export async function perform<I, T>({ authenticated, form, parse, execute, success }: PerformInput<I, T>): Promise<ActionState> {
  if (!authenticated) return failure("Sua sessão expirou. Entre novamente.");
  const key = form.get("idempotencyKey");
  if (typeof key !== "string" || key === "") return failure("Formulário inválido. Recarregue a página.");
  const input = parse(form);
  if (!input.ok) return failure(input.error.message);

  try {
    const result = await execute(key, input.value);
    if (!result.ok) return failure(result.error.message);
  } catch (error) {
    logger.error({ err: error }, "form action failed");
    return failure("Algo deu errado. Tente de novo.");
  }
  return { status: "ok", message: success, nonce: Date.now() };
}
