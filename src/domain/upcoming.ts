import { diffInDays, type IsoDate } from "./date";
import { PRIORITY_RANK, type Expense } from "./types";

export interface UpcomingItem {
  expense: Expense;
  daysUntilDue: number; // negative when overdue
  overdue: boolean;
  payable: boolean; // false while today is before availableFrom
  daysUntilAvailable: number; // 0 when already payable
}

export interface UpcomingOptions {
  limit?: number;
  onlyPayable?: boolean;
}

// Due date decides the order; priority only breaks ties between expenses due on the same day.
export function compareByDueThenPriority(a: Expense, b: Expense): number {
  return (
    a.dueDate.localeCompare(b.dueDate) ||
    PRIORITY_RANK[b.priority] - PRIORITY_RANK[a.priority] ||
    a.name.localeCompare(b.name) ||
    a.id.localeCompare(b.id)
  );
}

function toItem(expense: Expense, today: IsoDate): UpcomingItem {
  const daysUntilDue = diffInDays(today, expense.dueDate);
  const daysUntilAvailable = expense.availableFrom === null ? 0 : Math.max(0, diffInDays(today, expense.availableFrom));
  return { expense, daysUntilDue, overdue: daysUntilDue < 0, payable: daysUntilAvailable === 0, daysUntilAvailable };
}

export function upcomingDues(
  expenses: readonly Expense[],
  today: IsoDate,
  options: UpcomingOptions = {},
): UpcomingItem[] {
  const items = expenses
    .filter((e) => e.status === "pending")
    .sort(compareByDueThenPriority)
    .map((e) => toItem(e, today))
    .filter((item) => !options.onlyPayable || item.payable);

  return options.limit === undefined ? items : items.slice(0, options.limit);
}
