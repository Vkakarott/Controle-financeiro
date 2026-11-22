import { beforeEach, describe, expect, it, vi } from "vitest";
import { ok } from "@/domain/result";
import { text } from "@/server/forms/fields";
import { act } from "./act";

// vi.mock calls are hoisted above the imports, so ./act sees the mocks.
const mocks = vi.hoisted(() => ({
  currentUser: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/app/current-user", () => ({ currentUser: mocks.currentUser }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/server/logger", () => ({ logger: { error: vi.fn() } }));

function form(): FormData {
  const data = new FormData();
  data.set("idempotencyKey", "k1");
  data.set("name", "Luz");
  return data;
}

const parse = (data: FormData) => text(data, "name", "o nome");

describe("act", () => {
  beforeEach(() => vi.clearAllMocks());

  it("refuses a request without a signed-in user (no session, or a user removed since) without running the command", async () => {
    mocks.currentUser.mockResolvedValue(null);
    const execute = vi.fn(async () => ok(true));

    const state = await act(form(), parse, execute, "Salvo.");

    expect(state).toMatchObject({ status: "error", message: "Sua sessão expirou. Entre novamente." });
    expect(execute).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("runs the command with the signed-in user's database and refreshes the pages", async () => {
    const db = { $userId: "user-1" };
    mocks.currentUser.mockResolvedValue({ user: { id: "user-1", email: "a@example.com", name: "A" }, db });
    const execute = vi.fn(async () => ok(true));

    expect(await act(form(), parse, execute, "Salvo.")).toMatchObject({ status: "ok" });
    expect(execute).toHaveBeenCalledWith(db, "k1", "Luz");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });
});
