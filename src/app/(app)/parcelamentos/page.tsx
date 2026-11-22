import { createPlanAction, deletePlanAction, updatePlanAction } from "@/app/actions/registry";
import { requireUser } from "@/app/current-user";
import { ActionForm } from "@/components/forms/action-form";
import { Disclosure } from "@/components/panel/disclosure";
import { Empty, Section } from "@/components/panel/section";
import { PlanFields } from "@/components/registry/plan-fields";
import { formatMoney, invoiceName } from "@/lib/format";
import { today } from "@/server/clock";
import { loadPanel } from "@/server/panel";
import { listCategories, type CategoryItem } from "@/server/services/categories";
import type { InvoiceOption } from "@/server/services/dashboard";
import { listInstallmentPlans, type PlanItem } from "@/server/services/installment-plans";

export const dynamic = "force-dynamic";

function PlanRow({ plan, categories, invoices }: { plan: PlanItem; categories: CategoryItem[]; invoices: InvoiceOption[] }) {
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
      <span className="font-medium">{plan.description}</span>
      <span className="tabular-nums">
        {plan.totalInstallments}x {formatMoney(plan.amountCents)}
      </span>
      <span className="text-zinc-500">
        lançadas {plan.createdInstallments}/{plan.totalInstallments}
      </span>
      <span className="text-xs text-zinc-500">
        desde {invoiceName(plan.firstInvoiceStart)}, dia {plan.dayOfMonth}
      </span>
      <Disclosure label="Ações" itemName={plan.description} align="right" className="ml-auto">
        <div className="flex flex-col gap-4">
          <ActionForm action={updatePlanAction} submitLabel="Salvar alterações" resetOnSuccess={false}>
            <PlanFields plan={plan} categories={categories} invoices={invoices} />
          </ActionForm>
          <p className="text-xs text-zinc-500">Excluir interrompe as próximas parcelas; as já lançadas ficam.</p>
          <ActionForm action={deletePlanAction} submitLabel="Excluir parcelamento" variant="danger" resetOnSuccess={false}>
            <input type="hidden" name="id" value={plan.id} />
          </ActionForm>
        </div>
      </Disclosure>
    </li>
  );
}

export default async function PlansPage() {
  const { db } = await requireUser();
  const [{ dashboard }, plans, categories] = await Promise.all([loadPanel(db, today()), listInstallmentPlans(db), listCategories(db)]);
  const invoices = dashboard.invoiceOptions;
  const create = (
    <Disclosure label="+ Novo parcelamento" align="right">
      <ActionForm action={createPlanAction} submitLabel="Criar parcelamento">
        <PlanFields categories={categories} invoices={invoices} />
      </ActionForm>
    </Disclosure>
  );
  return (
    <Section title="Parcelamentos" actions={create}>
      <p className="mb-3 text-sm text-zinc-500">Cada parcela é lançada na sua fatura, a partir da atual. Editar vale para as próximas parcelas.</p>
      {plans.length === 0 ? (
        <Empty>Nenhum parcelamento ainda.</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
          {plans.map((plan) => (
            <PlanRow key={plan.id} plan={plan} categories={categories} invoices={invoices} />
          ))}
        </ul>
      )}
    </Section>
  );
}
