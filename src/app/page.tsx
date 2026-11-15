import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { ModeToggle } from "@/components/ToggleTheme";

export default async function Page() {
  const session = await auth();
  if (!session) redirect("/signin");

  return (
    <main className="flex min-h-screen flex-col">
      <ModeToggle />
      <section className="flex flex-1 items-center justify-center">
        <h1 className="text-xl font-semibold">Painel financeiro em construção</h1>
      </section>
    </main>
  );
}
