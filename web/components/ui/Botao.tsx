/**
 * Botão nos estilos do HIG: preenchido (ação principal, uma por tela), tingido (secundária) e
 * simples (terciária, sem fundo). Altura mínima de 44 px (alvo de toque do iOS).
 */

import type { ButtonHTMLAttributes, ReactNode } from "react";

type Estilo = "preenchido" | "tingido" | "simples";

const ESTILOS: Record<Estilo, string> = {
  preenchido: "bg-destaque-preenchido text-sobre-destaque hover:brightness-110 active:brightness-95",
  tingido: "bg-destaque-suave text-destaque hover:bg-preenchimento-2",
  simples: "text-destaque hover:bg-preenchimento-3",
};

interface BotaoProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  estilo?: Estilo;
  icone?: ReactNode;
  carregando?: boolean;
}

export function Botao({ estilo = "preenchido", icone, carregando = false, className = "", children, disabled, ...resto }: BotaoProps) {
  return (
    <button
      {...resto}
      disabled={disabled || carregando}
      aria-busy={carregando || undefined}
      className={`inline-flex min-h-alvo min-w-alvo items-center justify-center gap-2 rounded-controle px-4 text-manchete font-semibold transition-[filter,background-color] disabled:cursor-not-allowed disabled:opacity-40 ${ESTILOS[estilo]} ${className}`}
    >
      {carregando ? <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" /> : icone}
      {children}
    </button>
  );
}
