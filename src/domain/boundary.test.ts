import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";

const DOMAIN_FILE = "src/domain/fixture.ts";

async function lintDomainSource(source: string): Promise<string[]> {
  const eslint = new ESLint({ cwd: process.cwd() });
  const [result] = await eslint.lintText(source, { filePath: DOMAIN_FILE });
  return result.messages.map((message) => message.ruleId ?? "parse-error");
}

describe("domain import boundary", () => {
  it("accepts pure code", async () => {
    const rules = await lintDomainSource(
      "export function add(a: number, b: number): number {\n  return a + b;\n}\n",
    );
    expect(rules).toEqual([]);
  });

  it("rejects imports of the database layer", async () => {
    const rules = await lintDomainSource('import { prisma } from "@/lib/prisma";\nexport const x = prisma;\n');
    expect(rules).toContain("no-restricted-imports");
  });

  it("rejects framework imports", async () => {
    const rules = await lintDomainSource('import { redirect } from "next/navigation";\nexport const x = redirect;\n');
    expect(rules).toContain("no-restricted-imports");
  });

  it("rejects reading the clock", async () => {
    const rules = await lintDomainSource(
      "export const a = Date.now();\nexport const b = new Date();\n",
    );
    expect(rules.filter((rule) => rule === "no-restricted-syntax")).toHaveLength(2);
  });
});
