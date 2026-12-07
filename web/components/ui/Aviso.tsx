/**
 * Aviso dentro do conteúdo (não é alerta modal): informação, atenção ou erro, com ícone e texto.
 * Erros são anunciados a leitores de tela (role="alert"); os demais, de forma educada (status).
 */

import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

type Tipo = "info" | "atencao" | "erro";

const TIPOS: Record<Tipo, { Icone: typeof Info; cor: string }> = {
  info: { Icone: Info, cor: "bg-destaque-suave text-destaque" },
  atencao: { Icone: TriangleAlert, cor: "bg-atencao-suave text-atencao" },
  erro: { Icone: CircleAlert, cor: "bg-negativo-suave text-negativo" },
};

export function Aviso({ tipo = "info", titulo, children, acao }: { tipo?: Tipo; titulo?: ReactNode; children?: ReactNode; acao?: ReactNode }) {
  const { Icone, cor } = TIPOS[tipo];
  return (
    <div role={tipo === "erro" ? "alert" : "status"} className="flex gap-3 rounded-grupo bg-celula p-4">
      <span className={`flex size-8 shrink-0 items-center justify-center rounded-full ${cor}`}>
        <Icone aria-hidden className="size-4.5" strokeWidth={2.4} />
      </span>
      <div className="min-w-0 flex-1">
        {titulo ? <p className="text-manchete font-semibold text-rotulo">{titulo}</p> : null}
        {children ? <div className="text-subtitulo text-rotulo-2 [&_li]:mt-1">{children}</div> : null}
        {acao ? <div className="mt-2">{acao}</div> : null}
      </div>
    </div>
  );
}
