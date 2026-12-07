"use client";

/**
 * Estrutura do app, como recomenda o HIG para quatro áreas de mesmo nível:
 * - telas largas (≥ 1024 px): barra lateral fixa à esquerda, sempre visível;
 * - telas estreitas: barra de abas na parte de baixo, sobre o conteúdo, com material translúcido.
 * O material fica só na camada de navegação; o conteúdo nunca é translúcido.
 */

import { ClipboardList, Database, Scale, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const AREAS = [
  { href: "/", rotulo: "Analisar", Icone: Search },
  { href: "/auditoria", rotulo: "Auditoria", Icone: ClipboardList },
  { href: "/regras", rotulo: "Regras", Icone: Scale },
  { href: "/dados", rotulo: "Dados", Icone: Database },
] as const;

function ativa(pathname: string, href: string) {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

export function Casca({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-dvh lg:flex">
      <a
        href="#conteudo"
        className="sr-only z-50 rounded-controle bg-destaque-preenchido px-4 py-2 text-sobre-destaque focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Pular para o conteúdo
      </a>

      {/* Barra lateral (telas largas) */}
      <nav aria-label="Áreas" className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-material-borda bg-material px-3 py-5 backdrop-blur-xl lg:flex">
        <p className="mb-6 px-3 text-titulo-3 font-bold tracking-tight text-rotulo">
          Recomendador
          <span className="block text-subtitulo font-normal text-rotulo-2">de Ativos</span>
        </p>
        <ul className="flex flex-col gap-0.5">
          {AREAS.map(({ href, rotulo, Icone }) => {
            const atual = ativa(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={atual ? "page" : undefined}
                  className={`flex min-h-alvo items-center gap-3 rounded-controle px-3 text-corpo transition-colors ${
                    atual ? "bg-destaque-suave font-semibold text-destaque" : "text-rotulo hover:bg-preenchimento-3"
                  }`}
                >
                  <Icone aria-hidden className="size-5" strokeWidth={atual ? 2.4 : 2} />
                  {rotulo}
                </Link>
              </li>
            );
          })}
        </ul>
        <p className="mt-auto px-3 text-legenda text-rotulo-2">Dados lidos do Databricks em tempo real.</p>
      </nav>

      <main id="conteudo" className="min-w-0 flex-1 pb-[calc(5rem+env(safe-area-inset-bottom))] lg:pb-0">
        {children}
      </main>

      {/* Barra de abas (telas estreitas) */}
      <nav
        aria-label="Áreas"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-material-borda bg-material pb-[env(safe-area-inset-bottom)] backdrop-blur-xl lg:hidden"
      >
        <ul className="mx-auto grid max-w-lg grid-cols-4">
          {AREAS.map(({ href, rotulo, Icone }) => {
            const atual = ativa(pathname, href);
            return (
              <li key={href}>
                <Link
                  href={href}
                  aria-current={atual ? "page" : undefined}
                  className={`flex min-h-[3.25rem] flex-col items-center justify-center gap-0.5 text-legenda-2 font-medium ${atual ? "text-destaque" : "text-rotulo-2"}`}
                >
                  <Icone aria-hidden className="size-6" strokeWidth={atual ? 2.4 : 1.9} />
                  {rotulo}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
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
  return <div className={`mx-auto w-full px-4 pb-10 sm:px-6 lg:px-10 ${largura === "larga" ? "max-w-6xl" : "max-w-3xl"}`}>{children}</div>;
}
