import { describe, expect, it, vi } from "vitest";
import { fail, ok } from "@/domain/result";
import { text } from "./fields";
import { perform } from "./perform";

vi.mock("@/server/logger", () => ({ logger: { error: vi.fn() } }));

function form(values: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
}

const parse = (data: FormData) => text(data, "name", "o nome");

describe("perform", () => {
  it("runs the command with the form key and reports success", async () => {
    const execute = vi.fn(async () => ok({ id: "1" }));
    const state = await perform({ authenticated: true, form: form({ idempotencyKey: "k1", name: "Luz" }), parse, execute, success: "Salvo." });

    expect(execute).toHaveBeenCalledWith("k1", "Luz");
    expect(state).toMatchObject({ status: "ok", message: "Salvo." });
    expect(state.nonce).toBeGreaterThan(0);
  });

  it("refuses without a session or a key, and shows parse and domain errors", async () => {
    const execute = vi.fn(async () => fail("category_exists", "Já existe."));
    const base = { parse, execute, success: "Salvo." };

    expect(await perform({ ...base, authenticated: false, form: form({ idempotencyKey: "k", name: "x" }) })).toMatchObject({ status: "error" });
    expect(await perform({ ...base, authenticated: true, form: form({ name: "x" }) })).toMatchObject({ status: "error" });
    expect(await perform({ ...base, authenticated: true, form: form({ idempotencyKey: "k" }) })).toMatchObject({ message: "Informe o nome." });
    expect(execute).not.toHaveBeenCalled();
    expect(await perform({ ...base, authenticated: true, form: form({ idempotencyKey: "k", name: "x" }) })).toMatchObject({ message: "Já existe." });
  });

  it("hides unexpected errors behind a generic message", async () => {
    const execute = vi.fn(async () => {
      throw new Error("connection refused at 10.0.0.1");
    });
    const state = await perform({ authenticated: true, form: form({ idempotencyKey: "k", name: "x" }), parse, execute, success: "Salvo." });
    expect(state).toEqual({ status: "error", message: "Algo deu errado. Tente de novo.", nonce: 0 });
  });
});
