"use client";

import { useState } from "react";
import { CategorySelect } from "@/components/entries/selects";
import { DateInput, Field, MoneyInput, NumberInput, Select, TextInput } from "@/components/forms/fields";
import { PRIORITIES, type RecurringTemplate } from "@/domain/types";
import { centsToInput, PRIORITY_LABEL } from "@/lib/format";
import type { CategoryItem } from "@/server/services/categories";

// Priority and release days only exist for expenses, so they disappear while "Entrada" is chosen.
export function TemplateFields({ template, categories }: { template?: RecurringTemplate; categories: CategoryItem[] }) {
  const [kind, setKind] = useState<RecurringTemplate["kind"]>(template?.kind ?? "expense");
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {template ? (
        <>
          <input type="hidden" name="id" value={template.id} />
          <input type="hidden" name="kind" value={template.kind} />
        </>
      ) : (
        <Field label="Tipo">
          <Select name="kind" value={kind} onChange={(event) => setKind(event.target.value === "income" ? "income" : "expense")}>
            <option value="expense">Despesa</option>
            <option value="income">Entrada</option>
          </Select>
        </Field>
      )}
      <Field label="Nome">
        <TextInput name="name" defaultValue={template?.name} required />
      </Field>
      <Field label="Valor (R$)">
        <MoneyInput name="amount" defaultValue={template ? centsToInput(template.amountCents) : undefined} required />
      </Field>
      <Field label="Dia do mês" hint="De 1 a 31; em meses mais curtos vai para o último dia.">
        <NumberInput name="dayOfMonth" min={1} max={31} defaultValue={template?.dayOfMonth} required />
      </Field>
      {kind === "expense" && (
        <>
          <Field label="Prioridade" hint="Só para despesas.">
            <Select name="priority" defaultValue={template?.priority ?? "none"}>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABEL[p]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Liberar quantos dias antes" hint="Só para despesas. Vazio = sem bloqueio.">
            <NumberInput name="availableDaysBeforeDue" min={0} defaultValue={template?.availableDaysBeforeDue ?? undefined} />
          </Field>
        </>
      )}
      <Field label="Começa em" hint="Vazio = desde já.">
        <DateInput name="startDate" defaultValue={template?.startDate ?? undefined} />
      </Field>
      <Field label="Por quantos meses" hint="Vazio = sem fim. Exige a data de início.">
        <NumberInput name="months" min={1} defaultValue={template?.months ?? undefined} />
      </Field>
      <CategorySelect categories={categories} value={template?.categoryId} />
    </div>
  );
}
