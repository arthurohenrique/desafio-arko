"use client";

/**
 * Botões Voltar e Avançar do histórico, no padrão da barra de ferramentas do HIG (Safari, Finder):
 * só o ícone de chevron, sem borda, na cor de destaque, com alvo de 44 px de altura e nome para
 * leitores de tela. Ficam desabilitados quando não há para onde ir.
 *
 * O estado vem da Navigation API do navegador (canGoBack / canGoForward), que acompanha também as
 * análises gravadas na URL (?q=). Sem essa API, os dois ficam sempre ativos: o navegador ignora um
 * "voltar" sem histórico.
 */

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useSyncExternalStore } from "react";

interface Navegacao extends EventTarget {
  canGoBack: boolean;
  canGoForward: boolean;
}

const navegacao = () => (typeof window === "undefined" ? undefined : (window as unknown as { navigation?: Navegacao }).navigation);

function assinar(aviso: () => void) {
  const nav = navegacao();
  // O Next grava o histórico dentro de um useInsertionEffect, e a Navigation API avisa na mesma hora.
  // Atualizar o React ali é proibido ("useInsertionEffect must not schedule updates"): adia o aviso.
  const adiado = () => queueMicrotask(aviso);
  nav?.addEventListener("currententrychange", adiado);
  return () => nav?.removeEventListener("currententrychange", adiado);
}

// Retorna um texto curto (e não um objeto) para o React comparar os estados por valor.
function lerEstado() {
  const nav = navegacao();
  if (!nav) return "11";
  return `${nav.canGoBack ? 1 : 0}${nav.canGoForward ? 1 : 0}`;
}

export function VoltarAvancar() {
  const estado = useSyncExternalStore(assinar, lerEstado, () => "00");
  const podeVoltar = estado[0] === "1";
  const podeAvancar = estado[1] === "1";
  const botao =
    "flex min-h-alvo min-w-9 items-center justify-center rounded-controle text-destaque transition-colors hover:bg-preenchimento-3 active:bg-preenchimento-2 disabled:pointer-events-none disabled:text-rotulo-3";

  return (
    <div role="group" aria-label="Histórico" className="-ml-2 flex items-center">
      <button type="button" className={botao} onClick={() => window.history.back()} disabled={!podeVoltar} aria-label="Voltar" title="Voltar">
        <ChevronLeft aria-hidden className="size-6" strokeWidth={2.2} />
      </button>
      <button type="button" className={botao} onClick={() => window.history.forward()} disabled={!podeAvancar} aria-label="Avançar" title="Avançar">
        <ChevronRight aria-hidden className="size-6" strokeWidth={2.2} />
      </button>
    </div>
  );
}
