import type { Metadata } from "next";

import { CabecalhoPagina, Conteudo } from "@/components/casca/Casca";
import { Aviso } from "@/components/ui/Aviso";

export const metadata: Metadata = { title: "Auditoria" };

// Página provisória: o conteúdo entra na Fase 6.
export default function Pagina() {
  return (
    <Conteudo>
      <CabecalhoPagina titulo="Auditoria" subtitulo="Consultas feitas na plataforma e o veredito de cada uma." />
      <Aviso titulo="Em construção">Esta área entra na próxima fase.</Aviso>
    </Conteudo>
  );
}
