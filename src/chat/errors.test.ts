import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { apiErrorMessage, errorSummary } from "./errors";

const SECRET = "sk-ant-secret-in-the-error";
const apiError = (status: number): unknown => Anthropic.APIError.generate(status, { error: { message: SECRET } }, SECRET, new Headers());

describe("apiErrorMessage", () => {
  it("explains each kind of API failure in Portuguese", () => {
    expect(apiErrorMessage(apiError(401))).toContain("ANTHROPIC_API_KEY foi recusada");
    expect(apiErrorMessage(apiError(403))).toContain("ANTHROPIC_API_KEY foi recusada");
    expect(apiErrorMessage(apiError(404))).toContain("CHAT_MODEL");
    expect(apiErrorMessage(apiError(429))).toContain("limitando");
    expect(apiErrorMessage(apiError(400))).toContain("não aceitou");
    expect(apiErrorMessage(apiError(529))).toContain("instável");
    expect(apiErrorMessage(new Anthropic.APIConnectionError({ message: SECRET }))).toContain("conectar");
    expect(apiErrorMessage(new Error(SECRET))).toBe("Não foi possível responder agora. Tente de novo.");
  });

  it("never repeats the error text", () => {
    for (const status of [400, 401, 404, 429, 500]) expect(apiErrorMessage(apiError(status))).not.toContain(SECRET);
  });
});

describe("errorSummary", () => {
  it("keeps only the error name and the HTTP status", () => {
    expect(errorSummary(apiError(429))).toEqual({ name: "RateLimitError", status: 429 });
    expect(errorSummary(new TypeError(SECRET))).toEqual({ name: "TypeError" });
    expect(errorSummary("boom")).toEqual({ name: "unknown" });
    expect(JSON.stringify(errorSummary(apiError(401)))).not.toContain(SECRET);
  });
});
