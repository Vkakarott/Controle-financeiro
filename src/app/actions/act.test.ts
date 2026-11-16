import { beforeEach, describe, expect, it, vi } from "vitest";
import { ok } from "@/domain/result";
import { text } from "@/server/forms/fields";
import { act } from "./act";

// vi.mock calls are hoisted above the imports, so ./act sees the mocks.
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  isOwnerSession: vi.fn(),
  revalidatePath: vi.fn(),
}));

vi.mock("@/auth", () => ({ auth: mocks.auth }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/server/auth/owner-session", () => ({ isOwnerSession: mocks.isOwnerSession }));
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

  it("refuses a session that is not the owner's (invalid or revoked) without running the command", async () => {
    mocks.auth.mockResolvedValue({ user: { id: "removed-user" } });
    mocks.isOwnerSession.mockResolvedValue(false);
    const execute = vi.fn(async () => ok(true));

    const state = await act(form(), parse, execute, "Salvo.");

    expect(state).toMatchObject({ status: "error", message: "Sua sessão expirou. Entre novamente." });
    expect(execute).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("runs the command for the owner and refreshes the pages", async () => {
    const session = { user: { id: "owner" } };
    mocks.auth.mockResolvedValue(session);
    mocks.isOwnerSession.mockResolvedValue(true);
    const execute = vi.fn(async () => ok(true));

    expect(await act(form(), parse, execute, "Salvo.")).toMatchObject({ status: "ok" });
    expect(mocks.isOwnerSession).toHaveBeenCalledWith({}, session);
    expect(execute).toHaveBeenCalledWith("k1", "Luz");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/", "layout");
  });
});
