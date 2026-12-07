"use client";

/**
 * Controle segmentado do HIG (escolha única): segmentos de mesma largura, rótulos curtos,
 * no máximo 5. Para leitores de tela é um grupo de botões de opção; as setas mudam a escolha.
 */

import { useRef, type KeyboardEvent } from "react";

interface Opcao<T extends string | number> {
  valor: T;
  rotulo: string;
  desabilitada?: boolean;
}

interface ControleSegmentadoProps<T extends string | number> {
  rotulo: string;
  opcoes: Opcao<T>[];
  valor: T;
  aoMudar: (valor: T) => void;
}

export function ControleSegmentado<T extends string | number>({ rotulo, opcoes, valor, aoMudar }: ControleSegmentadoProps<T>) {
  const botoes = useRef<(HTMLButtonElement | null)[]>([]);
  const habilitadas = opcoes.filter((o) => !o.desabilitada);

  function teclado(evento: KeyboardEvent) {
    const passo = evento.key === "ArrowRight" || evento.key === "ArrowDown" ? 1 : evento.key === "ArrowLeft" || evento.key === "ArrowUp" ? -1 : 0;
    if (!passo || !habilitadas.length) return;
    evento.preventDefault();
    const atual = habilitadas.findIndex((o) => o.valor === valor);
    const proxima = habilitadas[(atual + passo + habilitadas.length) % habilitadas.length];
    aoMudar(proxima.valor);
    botoes.current[opcoes.indexOf(proxima)]?.focus();
  }

  return (
    <div role="radiogroup" aria-label={rotulo} onKeyDown={teclado} className="inline-flex w-full rounded-[9px] bg-preenchimento-3 p-0.5">
      {opcoes.map((opcao, i) => {
        const selecionada = opcao.valor === valor;
        return (
          <button
            key={String(opcao.valor)}
            ref={(el) => {
              botoes.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={selecionada}
            tabIndex={selecionada ? 0 : -1}
            disabled={opcao.desabilitada}
            onClick={() => aoMudar(opcao.valor)}
            className={`min-h-9 flex-1 rounded-[7px] px-3 text-subtitulo transition-colors disabled:opacity-35 ${
              selecionada ? "bg-celula font-semibold text-rotulo shadow-[0_1px_3px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.04)]" : "text-rotulo hover:bg-preenchimento-3"
            }`}
          >
            {opcao.rotulo}
          </button>
        );
      })}
    </div>
  );
}
