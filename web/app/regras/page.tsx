import type { Metadata } from "next";

import { CabecalhoPagina, Conteudo } from "@/components/casca/Casca";
import { Aviso } from "@/components/ui/Aviso";

export const metadata: Metadata = { title: "Regras" };

// Página provisória: o conteúdo entra na Fase 6.
export default function Pagina() {
  return (
    <Conteudo>
      <CabecalhoPagina titulo="Regras" subtitulo="Regras e parâmetros da filosofia, lidos do Databricks." />
      <Aviso titulo="Em construção">Esta área entra na próxima fase.</Aviso>
    </Conteudo>
  );
}
