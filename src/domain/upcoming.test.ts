import { describe, expect, it } from "vitest";
import { makeExpense, makePaidExpense } from "./testing/builders";
import { upcomingDues } from "./upcoming";

const today = "2026-11-10";
const names = (items: { expense: { name: string } }[]): string[] => items.map((i) => i.expense.name);

describe("upcomingDues", () => {
  it("lists only pending expenses, ordered by due date", () => {
    const items = upcomingDues(
      [
        makeExpense({ name: "C", dueDate: "2026-11-25" }),
        makePaidExpense({ name: "paga", dueDate: "2026-11-11" }),
        makeExpense({ name: "A", dueDate: "2026-11-12" }),
        makeExpense({ name: "B", dueDate: "2026-11-20" }),
      ],
      today,
    );
    expect(names(items)).toEqual(["A", "B", "C"]);
  });

  it("uses priority only to break ties on the same due date", () => {
    const items = upcomingDues(
      [
        makeExpense({ name: "baixa", dueDate: "2026-11-15", priority: "low" }),
        makeExpense({ name: "alta", dueDate: "2026-11-15", priority: "high" }),
        makeExpense({ name: "mais cedo", dueDate: "2026-11-12", priority: "none" }),
        makeExpense({ name: "normal", dueDate: "2026-11-15", priority: "normal" }),
      ],
      today,
    );
    expect(names(items)).toEqual(["mais cedo", "alta", "normal", "baixa"]);
  });

  it("does not let a high priority jump ahead of an earlier due date", () => {
    const items = upcomingDues(
      [makeExpense({ name: "urgente", dueDate: "2026-11-30", priority: "high" }), makeExpense({ name: "cedo", dueDate: "2026-11-11" })],
      today,
    );
    expect(names(items)).toEqual(["cedo", "urgente"]);
  });

  it("flags overdue expenses and keeps them first", () => {
    const [first, second] = upcomingDues(
      [makeExpense({ name: "hoje", dueDate: today }), makeExpense({ name: "atrasada", dueDate: "2026-11-02" })],
      today,
    );
    expect(first.expense.name).toBe("atrasada");
    expect(first).toMatchObject({ overdue: true, daysUntilDue: -8 });
    expect(second).toMatchObject({ overdue: false, daysUntilDue: 0 });
  });

  it("marks expenses that are not released yet and can filter them out", () => {
    const expenses = [
      makeExpense({ name: "liberada", dueDate: "2026-11-20", availableFrom: "2026-11-10" }),
      makeExpense({ name: "bloqueada", dueDate: "2026-11-15", availableFrom: "2026-11-14" }),
      makeExpense({ name: "sem data", dueDate: "2026-11-18" }),
    ];
    const all = upcomingDues(expenses, today);
    expect(all.find((i) => i.expense.name === "bloqueada")).toMatchObject({ payable: false, daysUntilAvailable: 4 });
    expect(all.find((i) => i.expense.name === "liberada")).toMatchObject({ payable: true, daysUntilAvailable: 0 });
    expect(names(upcomingDues(expenses, today, { onlyPayable: true }))).toEqual(["sem data", "liberada"]);
  });

  it("applies the limit after ordering", () => {
    const expenses = [makeExpense({ name: "B", dueDate: "2026-11-20" }), makeExpense({ name: "A", dueDate: "2026-11-12" })];
    expect(names(upcomingDues(expenses, today, { limit: 1 }))).toEqual(["A"]);
  });

  it("does not mutate its input", () => {
    const expenses = [makeExpense({ dueDate: "2026-11-20" }), makeExpense({ dueDate: "2026-11-12" })];
    const before = expenses.map((e) => e.id);
    upcomingDues(expenses, today);
    expect(expenses.map((e) => e.id)).toEqual(before);
  });
});
