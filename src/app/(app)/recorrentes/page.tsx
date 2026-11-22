import { createTemplateAction, deleteTemplateAction, updateTemplateAction } from "@/app/actions/registry";
import { requireUser } from "@/app/current-user";
import { ActionForm } from "@/components/forms/action-form";
import { Disclosure } from "@/components/panel/disclosure";
import { Empty, Section } from "@/components/panel/section";
import { TemplateFields } from "@/components/registry/template-fields";
import type { RecurringTemplate } from "@/domain/types";
import { formatDate, formatMoney } from "@/lib/format";
import { listCategories, type CategoryItem } from "@/server/services/categories";
import { listRecurringTemplates } from "@/server/services/recurring-templates";

export const dynamic = "force-dynamic";

function span(t: RecurringTemplate): string {
  if (!t.startDate) return "Sempre";
  return t.months ? `${t.months} meses desde ${formatDate(t.startDate)}` : `Desde ${formatDate(t.startDate)}`;
}

function TemplateRow({ template, categories }: { template: RecurringTemplate; categories: CategoryItem[] }) {
  const category = categories.find((c) => c.id === template.categoryId)?.name;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
      <span className="w-16 text-xs text-zinc-500">{template.kind === "income" ? "Entrada" : "Despesa"}</span>
      <span className="font-medium">{template.name}</span>
      <span className="tabular-nums">{formatMoney(template.amountCents)}</span>
      <span className="text-zinc-500">todo dia {template.dayOfMonth}</span>
      <span className="text-xs text-zinc-500">{span(template)}</span>
      {category && <span className="text-xs text-zinc-500">{category}</span>}
      <Disclosure label="Ações" itemName={template.name} align="right" className="ml-auto">
        <div className="flex flex-col gap-4">
          <ActionForm action={updateTemplateAction} submitLabel="Salvar alterações" resetOnSuccess={false}>
            <TemplateFields template={template} categories={categories} />
          </ActionForm>
          <p className="text-xs text-zinc-500">Excluir só para as próximas faturas; os lançamentos já criados ficam.</p>
          <ActionForm action={deleteTemplateAction} submitLabel="Excluir recorrente" variant="danger" resetOnSuccess={false}>
            <input type="hidden" name="id" value={template.id} />
          </ActionForm>
        </div>
      </Disclosure>
    </li>
  );
}

export default async function TemplatesPage() {
  const { db } = await requireUser();
  const [templates, categories] = await Promise.all([listRecurringTemplates(db), listCategories(db)]);
  return (
    <Section title="Recorrentes" actions={<NewTemplate categories={categories} />}>
      <p className="mb-3 text-sm text-zinc-500">Lançados automaticamente a cada fatura, a partir da atual. Editar vale para as próximas.</p>
      {templates.length === 0 ? (
        <Empty>Nenhum recorrente ainda.</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
          {templates.map((t) => (
            <TemplateRow key={t.id} template={t} categories={categories} />
          ))}
        </ul>
      )}
    </Section>
  );
}

function NewTemplate({ categories }: { categories: CategoryItem[] }) {
  return (
    <Disclosure label="+ Novo recorrente" align="right">
      <ActionForm action={createTemplateAction} submitLabel="Criar recorrente">
        <TemplateFields categories={categories} />
      </ActionForm>
    </Disclosure>
  );
}
