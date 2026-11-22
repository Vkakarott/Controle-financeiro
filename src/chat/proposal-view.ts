// How a proposal is shown on the confirmation card: every argument, as the server will run it.
const LABELS: Record<string, string> = {
  name: "Nome",
  newName: "Novo nome",
  amount: "Valor",
  dueDate: "Vencimento",
  expectedDate: "Data prevista",
  availableFrom: "Disponível a partir de",
  category: "Categoria",
  priority: "Prioridade",
  invoiceId: "Fatura (id)",
  moveToInvoiceId: "Mover para a fatura (id)",
  expense: "Despesa",
  income: "Entrada",
};

function show(value: unknown): string {
  if (value === null) return "(nenhuma)";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object" && !Array.isArray(value)) {
    const { id, name, ...rest } = value as Record<string, unknown>;
    // A reference by name and/or id: both are shown, because both decide what is changed.
    if (Object.keys(rest).length === 0 && (id !== undefined || name !== undefined)) {
      return [name !== undefined && `"${String(name)}"`, id !== undefined && `id ${String(id)}`].filter(Boolean).join(", ");
    }
  }
  return JSON.stringify(value);
}

export interface ProposalLine {
  label: string;
  value: string;
}

/** One line per argument, in the order the model gave them. Nothing is hidden. */
export function proposalLines(args: Record<string, unknown>): ProposalLine[] {
  return Object.entries(args).map(([key, value]) => ({ label: LABELS[key] ?? key, value: show(value) }));
}
