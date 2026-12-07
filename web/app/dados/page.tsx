import type { Metadata } from "next";

import { CabecalhoPagina, Conteudo } from "@/components/casca/Casca";
import { Aviso } from "@/components/ui/Aviso";

export const metadata: Metadata = { title: "Dados" };

// Página provisória: o conteúdo entra na Fase 6.
export default function Pagina() {
  return (
    <Conteudo>
      <CabecalhoPagina titulo="Dados" subtitulo="Fontes, última execução do ETL e checagens de qualidade." />
      <Aviso titulo="Em construção">Esta área entra na próxima fase.</Aviso>
    </Conteudo>
  );
}
