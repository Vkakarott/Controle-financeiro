import Link from "next/link";
import type { ReactNode } from "react";
import { requireUser } from "@/app/current-user";
import { signOut } from "@/auth";
import { ModeToggle } from "@/components/ToggleTheme";

const NAV = [
  { href: "/", label: "Painel" },
  { href: "/chat", label: "Chat" },
  { href: "/faturas", label: "Faturas" },
  { href: "/recorrentes", label: "Recorrentes" },
  { href: "/parcelamentos", label: "Parcelamentos" },
  { href: "/categorias", label: "Categorias" },
  { href: "/configuracoes", label: "Configurações" },
];

async function signOutAction(): Promise<void> {
  "use server";
  await signOut({ redirectTo: "/signin" });
}

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user } = await requireUser();

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col gap-4 px-4 py-4 text-zinc-900 dark:text-zinc-100">
      <header className="flex flex-wrap items-center gap-4">
        <span className="text-lg font-semibold">Controle financeiro</span>
        <nav className="flex flex-wrap gap-1 text-sm">
          {NAV.map((item) => (
            <Link key={item.href} href={item.href} className="rounded-md px-2.5 py-1 hover:bg-zinc-200/70 dark:hover:bg-zinc-800">
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <span className="max-w-[12rem] truncate text-sm text-zinc-500" title={user.email}>
            {user.name}
          </span>
          <div className="w-12">
            <ModeToggle />
          </div>
          <form action={signOutAction}>
            <button type="submit" className="rounded-md px-2.5 py-1 text-sm hover:bg-zinc-200/70 dark:hover:bg-zinc-800">
              Sair
            </button>
          </form>
        </div>
      </header>
      <main className="flex flex-col gap-4">{children}</main>
    </div>
  );
}
