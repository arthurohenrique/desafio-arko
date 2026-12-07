/**
 * Selo do veredito: ícone + cor + texto. A cor nunca é o único sinal (HIG, acessibilidade):
 * cada veredito tem forma de ícone própria e o texto por extenso.
 */

import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";

export type ValorVeredito = "RECOMENDA" | "RECOMENDA_COM_CONDICAO" | "NAO_RECOMENDA";

const VEREDITOS: Record<ValorVeredito, { texto: string; Icone: typeof CircleCheck; cor: string }> = {
  RECOMENDA: { texto: "Recomenda", Icone: CircleCheck, cor: "bg-positivo-suave text-positivo" },
  RECOMENDA_COM_CONDICAO: { texto: "Recomenda com condição", Icone: TriangleAlert, cor: "bg-atencao-suave text-atencao" },
  NAO_RECOMENDA: { texto: "Não recomenda", Icone: CircleX, cor: "bg-negativo-suave text-negativo" },
};

export function textoVeredito(veredito: ValorVeredito): string {
  return VEREDITOS[veredito].texto;
}

export function SeloVeredito({ veredito, tamanho = "normal" }: { veredito: ValorVeredito; tamanho?: "normal" | "grande" }) {
  const { texto, Icone, cor } = VEREDITOS[veredito];
  const grande = tamanho === "grande";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full font-semibold ${cor} ${grande ? "px-3.5 py-1.5 text-manchete" : "px-2.5 py-1 text-subtitulo"}`}>
      <Icone aria-hidden className={grande ? "size-5" : "size-4"} strokeWidth={2.4} />
      {texto}
    </span>
  );
}
