import { createCategoryAction, deleteCategoryAction, renameCategoryAction } from "@/app/actions/registry";
import { requireUser } from "@/app/current-user";
import { ActionForm } from "@/components/forms/action-form";
import { Field, TextInput } from "@/components/forms/fields";
import { Disclosure } from "@/components/panel/disclosure";
import { Empty, Section } from "@/components/panel/section";
import { listCategories } from "@/server/services/categories";

export const dynamic = "force-dynamic";

export default async function CategoriesPage() {
  const { db } = await requireUser();
  const categories = (await listCategories(db)).filter((c) => !c.deleted);
  return (
    <Section title="Categorias">
      <ActionForm action={createCategoryAction} submitLabel="Adicionar" className="mb-4 max-w-sm">
        <Field label="Nova categoria" hint="Usar o nome de uma categoria excluída a traz de volta.">
          <TextInput name="name" required />
        </Field>
      </ActionForm>
      {categories.length === 0 ? (
        <Empty>Nenhuma categoria ainda.</Empty>
      ) : (
        <ul className="flex flex-col divide-y divide-zinc-100 dark:divide-zinc-800">
          {categories.map((category) => (
            <li key={category.id} className="flex items-center justify-between gap-2 py-2 text-sm">
              <span>{category.name}</span>
              <Disclosure label="Ações" itemName={category.name} align="right">
                <div className="flex flex-col gap-4">
                  <ActionForm action={renameCategoryAction} submitLabel="Renomear" resetOnSuccess={false}>
                    <input type="hidden" name="id" value={category.id} />
                    <Field label="Nome">
                      <TextInput name="name" defaultValue={category.name} required />
                    </Field>
                  </ActionForm>
                  <p className="text-xs text-zinc-500">Excluir não apaga lançamentos: eles mantêm a categoria no histórico.</p>
                  <ActionForm action={deleteCategoryAction} submitLabel="Excluir categoria" variant="danger" resetOnSuccess={false}>
                    <input type="hidden" name="id" value={category.id} />
                  </ActionForm>
                </div>
              </Disclosure>
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
