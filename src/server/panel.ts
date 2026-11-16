import type { IsoDate } from "@/domain/date";
import type { PrismaClient } from "@/generated/prisma/client";
import { getDashboard, type Dashboard, type DashboardOptions } from "./services/dashboard";
import { ensureInvoices } from "./services/ensure-invoices";

export interface Panel {
  dashboard: Dashboard;
  warning: string | null; // ensureInvoices failed: the panel still shows what exists
}

// What every screen needs: the invoices up to today exist and are filled, then one consistent read.
export async function loadPanel(db: PrismaClient, today: IsoDate, options: DashboardOptions = {}): Promise<Panel> {
  const ensured = await ensureInvoices(db, today);
  const dashboard = await getDashboard(db, today, options);
  return { dashboard, warning: ensured.ok ? null : ensured.error.message };
}
