import { describe, expect, it } from "vitest";
import { TOO_MANY_ATTEMPTS, signInErrorMessage } from "./sign-in-codes";

describe("signInErrorMessage", () => {
  it("asks to wait when the attempt limit was hit", () => {
    expect(signInErrorMessage(TOO_MANY_ATTEMPTS)).toBe("Muitas tentativas de entrada. Aguarde alguns minutos e tente de novo.");
  });

  it("reports wrong credentials for any other code", () => {
    expect(signInErrorMessage("credentials")).toBe("E-mail ou senha incorretos.");
    expect(signInErrorMessage(undefined)).toBe("E-mail ou senha incorretos.");
  });
});
