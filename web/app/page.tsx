import { CabecalhoPagina, Conteudo } from "@/components/casca/Casca";
import { Aviso } from "@/components/ui/Aviso";

// Página provisória: a tela de análise entra na Fase 6.
export default function Home() {
  return (
    <Conteudo>
      <CabecalhoPagina titulo="Analisar" subtitulo="Digite um ativo como você falaria com um assessor." />
      <Aviso titulo="Em construção">A tela de análise entra na próxima fase. A rota POST /api/analisar já funciona.</Aviso>
    </Conteudo>
  );
}
