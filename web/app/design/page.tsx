import type { Metadata } from "next";

import { CabecalhoPagina, Conteudo } from "@/components/casca/Casca";

import { Vitrine } from "./Vitrine";

export const metadata: Metadata = { title: "Design system" };

/** Vitrine do design system (tokens e componentes), para conferir o visual nos modos claro e escuro. */
export default function PaginaDesign() {
  return (
    <Conteudo>
      <CabecalhoPagina titulo="Design system" subtitulo="Componentes baseados no Apple Human Interface Guidelines, adaptados para web." />
      <Vitrine />
    </Conteudo>
  );
}
