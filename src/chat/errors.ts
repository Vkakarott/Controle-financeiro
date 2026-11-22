import Anthropic from "@anthropic-ai/sdk";
import type { StopReason } from "./conversation";

// What the owner reads when the model stops without an answer.
export const STOP_MESSAGES: Record<StopReason, string> = {
  refusal: "O modelo recusou este pedido. Tente reformular a pergunta.",
  cut_off: "A resposta ficou longa demais e foi interrompida. Peça algo mais específico.",
  too_many_steps: "Não consegui concluir em poucos passos. Divida o pedido em partes menores e confira no painel se algo já foi gravado.",
  no_answer: "O modelo não devolveu uma resposta. Tente de novo.",
  out_of_tokens: "Você atingiu o limite diário de uso do chat no meio desta resposta. Ele volta amanhã; confira no painel se algo já foi gravado.",
};

/** A message for the owner about a failed call to the Claude API. Never includes the error text. */
export function apiErrorMessage(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError) {
    return "A chave ANTHROPIC_API_KEY foi recusada pela API. Confira a chave no ambiente.";
  }
  if (error instanceof Anthropic.NotFoundError) return "O modelo configurado em CHAT_MODEL não foi encontrado.";
  if (error instanceof Anthropic.RateLimitError) return "A API está limitando os pedidos agora. Aguarde um pouco e tente de novo.";
  if (error instanceof Anthropic.BadRequestError) return "A API não aceitou este pedido. Comece uma nova conversa; se continuar, confira CHAT_MODEL.";
  if (error instanceof Anthropic.APIConnectionError) return "Não foi possível conectar à API do Claude. Tente de novo em instantes.";
  if (error instanceof Anthropic.APIError) return "A API do Claude está instável agora. Tente de novo em instantes.";
  return "Não foi possível responder agora. Tente de novo.";
}

/** What is safe to log about a failure: no message text, headers or request data. */
export function errorSummary(error: unknown): { name: string; status?: number } {
  if (error instanceof Anthropic.APIError) return { name: error.name, status: error.status };
  return { name: error instanceof Error ? error.name : "unknown" };
}
