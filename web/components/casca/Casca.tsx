"use client";

/**
 * Estrutura do app: uma barra fina no topo e o conteúdo numa coluna central.
 *
 * A tarefa principal é uma só (analisar um ativo), então ela ocupa a tela inteira; a Auditoria é uma
 * consulta de apoio e fica como link discreto na barra. O material translúcido fica só na barra; o
 * conteúdo nunca é translúcido (HIG, Materials).
 */

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, type MouseEvent, type ReactNode } from "react";

import { VoltarAvancar } from "./VoltarAvancar";

const LINKS = [
  { href: "/auditoria", rotulo: "Auditoria" },
] as const;

function LinksDaBarra({ atual }: { atual: string | null }) {
  return (
    <ul className="flex items-center">
      {LINKS.map(({ href, rotulo }) => {
        const ativo = atual?.startsWith(href) ?? false;
        return (
          <li key={href}>
            <Link
              href={href}
              aria-current={ativo ? "page" : undefined}
              className={`flex min-h-alvo items-center rounded-controle px-2.5 text-subtitulo sm:px-3 ${
                ativo ? "font-semibold text-rotulo" : "text-destaque hover:bg-preenchimento-3"
              }`}
            >
              {rotulo}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function LinksComDestaque() {
  return <LinksDaBarra atual={usePathname()} />;
}

/**
 * Título do site dentro de uma análise: o endereço já é "/", e o Next trataria o link como "mesma
 * página" e substituiria a entrada da análise no histórico (o Voltar a pularia). Aqui cria uma entrada
 * nova, sem consulta; a tela de análise percebe e volta ao início.
 */
function irParaInicio(evento: MouseEvent<HTMLAnchorElement>) {
  const comAnalise = typeof (window.history.state as { consulta?: unknown } | null)?.consulta === "string";
  if (window.location.pathname !== "/" || !comAnalise || evento.metaKey || evento.ctrlKey || evento.shiftKey) return;
  evento.preventDefault();
  window.history.pushState({}, "", "/");
}

export function Casca({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh">
      <a
        href="#conteudo"
        className="sr-only z-50 rounded-controle bg-destaque-preenchido px-4 py-2 text-sobre-destaque focus:not-sr-only focus:fixed focus:left-4 focus:top-4"
      >
        Pular para o conteúdo
      </a>

      <header className="sticky top-0 z-40 border-b border-material-borda bg-material pt-[env(safe-area-inset-top)] backdrop-blur-xl">
        <nav aria-label="Principal" className="mx-auto flex h-13 max-w-3xl items-center justify-between gap-2 px-4 sm:gap-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-1">
            <VoltarAvancar />
            <Link href="/" onClick={irParaInicio} className="flex min-h-alvo min-w-0 items-center gap-2 text-manchete font-semibold tracking-tight text-rotulo">
              {/* Marca da Arko (o mesmo ícone do favicon). Decorativa: o nome ao lado já identifica o link. */}
              <Image src="/marca/arko.png" alt="" width={28} height={28} priority className="size-7 shrink-0 rounded-[22%]" />
              <span className="truncate">
                <span className="hidden min-[400px]:inline">Recomendador</span>
                {/* Em telas muito estreitas fica só o ícone; o nome continua para leitores de tela. */}
                <span className="sr-only min-[400px]:hidden">Início</span>
                <span className="hidden sm:inline">&nbsp;de Ativos</span>
              </span>
            </Link>
          </div>
          {/* O destaque da área atual depende do endereço: fica em Suspense para não travar a pré-renderização,
              e até lá os links aparecem sem destaque. */}
          <Suspense fallback={<LinksDaBarra atual={null} />}>
            <LinksComDestaque />
          </Suspense>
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
