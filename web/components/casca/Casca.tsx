"use client";

/**
 * Estrutura do app: uma barra fina no topo e o conteúdo numa coluna central.
 *
 * A tarefa principal é uma só (analisar um ativo), então ela ocupa a tela inteira; Regras, Dados e
 * Auditoria são consultas de apoio e ficam como links discretos na barra. O material translúcido
 * fica só na barra; o conteúdo nunca é translúcido (HIG, Materials).
 */

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const LINKS = [
  { href: "/regras", rotulo: "Regras" },
  { href: "/dados", rotulo: "Dados" },
  { href: "/auditoria", rotulo: "Auditoria" },
] as const;

export function Casca({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-dvh">
      <a
        href="#conteudo"
        className="sr-only z-50 rounded-controle bg-destaque-preenchido px-4 py-2 text-sobre-destaque focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Pular para o conteúdo
      </a>

      <header className="sticky top-0 z-40 border-b border-material-borda bg-material pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <nav aria-label="Principal" className="mx-auto flex h-13 max-w-3xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link href="/" className="flex min-h-alvo items-center text-manchete font-semibold tracking-tight text-rotulo">
            Recomendador<span className="hidden sm:inline">&nbsp;de Ativos</span>
          </Link>
          <ul className="flex items-center">
            {LINKS.map(({ href, rotulo }) => {
              const atual = pathname.startsWith(href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={atual ? "page" : undefined}
                    className={`flex min-h-alvo items-center rounded-controle px-2.5 text-subtitulo sm:px-3 ${
                      atual ? "font-semibold text-rotulo" : "text-destaque hover:bg-preenchimento-3"
                    }`}
                  >
                    {rotulo}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>

      <main id="conteudo" className="pb-[env(safe-area-inset-bottom)]">
        {children}
      </main>
    </div>
  );
}

/** Cabeçalho de página com título grande (Large Title do HIG) e subtítulo opcional. */
export function CabecalhoPagina({ titulo, subtitulo, acessorio }: { titulo: string; subtitulo?: ReactNode; acessorio?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-3 pb-4 pt-6 lg:pt-10">
      <div className="min-w-0">
        <h1 className="text-titulo-grande font-bold tracking-tight text-rotulo">{titulo}</h1>
        {subtitulo ? <p className="mt-1 text-subtitulo text-rotulo-2">{subtitulo}</p> : null}
      </div>
      {acessorio}
    </header>
  );
}

/** Coluna de conteúdo com margens laterais do HIG (16 px no celular, mais no desktop). */
export function Conteudo({ children, largura = "normal" }: { children: ReactNode; largura?: "normal" | "larga" }) {
  return <div className={`mx-auto w-full px-4 pb-10 sm:px-6 ${largura === "larga" ? "max-w-6xl" : "max-w-3xl"}`}>{children}</div>;
}
