import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Income } from "@/domain/types";
import { ExpenseTable, IncomeTable } from "./invoice-detail";

type TableExpense = Parameters<typeof ExpenseTable>[0]["expenses"][number];

const expense: TableExpense = {
  id: "e1",
  name: "Wi-Fi",
  amountCents: 12_000,
  categoryId: null,
  availableFrom: null,
  dueDate: "2026-11-20",
  priority: "high",
  status: "pending",
  paidCents: null,
  paidAt: null,
  invoiceId: "i1",
  templateId: null,
  installmentPlanId: null,
  installmentNumber: null,
  reservedCents: 5_000,
  activeReservations: [],
};

const income: Income = {
  id: "n1",
  name: "Salário",
  amountCents: 500_000,
  categoryId: null,
  expectedDate: "2026-11-05",
  status: "receivable",
  receivedCents: null,
  receivedAt: null,
  invoiceId: "i1",
  templateId: null,
};

const count = (html: string, needle: string): number => html.split(needle).length - 1;

describe("ExpenseTable", () => {
  const html = renderToStaticMarkup(
    <ExpenseTable expenses={[expense]} actions={(e) => <button>menu {e.id}</button>} />,
  );

  it("labels each value cell for the card layout on narrow screens", () => {
    for (const label of ["Vencimento", "Valor", "Prioridade", "Reservado", "Situação"]) {
      expect(html).toContain(`data-label="${label}"`);
    }
  });

  it("renders a single markup, so the actions menu exists once per expense", () => {
    expect(count(html, "<table")).toBe(1);
    expect(count(html, "menu e1")).toBe(1);
  });

  it("hides the header row and turns rows into cards below md", () => {
    expect(html).toMatch(/<thead class="max-md:hidden">/);
    expect(html).toMatch(/<tr class="[^"]*max-md:grid[^"]*">/);
  });
});

describe("IncomeTable", () => {
  it("labels each value cell and keeps the actions menu", () => {
    const html = renderToStaticMarkup(<IncomeTable incomes={[income]} actions={(i) => <button>menu {i.id}</button>} />);
    for (const label of ["Previsão", "Valor", "Situação"]) expect(html).toContain(`data-label="${label}"`);
    expect(count(html, "menu n1")).toBe(1);
    expect(html).toContain("A receber");
  });
});
