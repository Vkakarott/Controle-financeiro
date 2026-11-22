import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestPrisma, resetWithUser, testUserDb } from "@/server/testing/db";
import { CHAT_READ_TOOLS, CHAT_WRITE_TOOLS, TOOL_NOT_OFFERED_MESSAGE, openChatToolbox, type ChatToolbox } from "./toolbox";

const root = createTestPrisma();
const prisma = testUserDb(root);
const deps = { db: prisma, today: () => "2026-11-20" };
let toolbox: ChatToolbox | undefined;

const open = async (allowWrites: boolean): Promise<ChatToolbox> => (toolbox = await openChatToolbox(deps, allowWrites));
const names = (box: ChatToolbox): string[] => box.definitions.map((tool) => tool.name).sort();

beforeEach(async () => {
  await resetWithUser(root);
});

afterEach(async () => {
  await toolbox?.close();
  toolbox = undefined;
});

afterAll(async () => {
  await root.$disconnect();
});

describe("openChatToolbox", () => {
  it("offers only the reading tools by default, each with a description and an object schema", async () => {
    const box = await open(false);
    expect(names(box)).toEqual([...CHAT_READ_TOOLS].sort());
    for (const tool of box.definitions) {
      expect(tool.description).toBeTruthy();
      expect(tool.input_schema.type).toBe("object");
    }
  });

  it("adds the reversible writes when writes are allowed, and never the irreversible tools", async () => {
    const box = await open(true);
    expect(names(box)).toEqual([...CHAT_READ_TOOLS, ...CHAT_WRITE_TOOLS].sort());
    for (const forbidden of ["pay_expense", "receive_income", "delete_expense", "set_opening_balance", "adjust_real_balance"]) {
      expect(names(box)).not.toContain(forbidden);
    }
  });

  it("runs an offered tool against the database", async () => {
    const outcome = await (await open(false)).call("get_summary", {});
    expect(outcome.isError).toBe(false);
    expect(outcome.text).toContain("saldo inicial");
  });

  it("refuses a writing tool in read-only mode without running it", async () => {
    const box = await open(false);
    const outcome = await box.call("create_category", { name: "Mercado" });
    expect(outcome).toEqual({ text: TOOL_NOT_OFFERED_MESSAGE, isError: true });
    expect(await prisma.category.count()).toBe(0);
  });

  it("refuses a tool that is never offered, even with writes allowed", async () => {
    const box = await open(true);
    expect(await box.call("delete_category", { category: { name: "Mercado" } })).toEqual({ text: TOOL_NOT_OFFERED_MESSAGE, isError: true });
    expect(await box.call("get_summary", "not-an-object")).toEqual({ text: TOOL_NOT_OFFERED_MESSAGE, isError: true });
  });

  it("writes through an offered tool when writes are allowed", async () => {
    const outcome = await (await open(true)).call("create_category", { name: "Mercado" });
    expect(outcome.isError).toBe(false);
    expect(await prisma.category.count()).toBe(1);
  });

  it("answers invalid arguments as a tool error instead of throwing", async () => {
    const outcome = await (await open(false)).call("search_entries", { query: 42 });
    expect(outcome.isError).toBe(true);
  });
});
