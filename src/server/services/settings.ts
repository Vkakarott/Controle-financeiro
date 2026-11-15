import { MIN_INVOICE_START_DAY } from "@/domain/invoice-period";
import type { Tx } from "@/server/commands/run-command";

const SETTINGS_ID = "singleton";

export async function getInvoiceStartDay(tx: Tx): Promise<number> {
  const settings = await tx.settings.findUnique({ where: { id: SETTINGS_ID } });
  return settings?.invoiceStartDay ?? MIN_INVOICE_START_DAY;
}
