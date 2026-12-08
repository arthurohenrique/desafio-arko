import { Analisador } from "@/components/analise/Analisador";
import { Conteudo } from "@/components/casca/Casca";

/**
 * Tela de análise. O endereço fica sempre em "/": a consulta vai no estado do histórico (lib/url.ts),
 * e o Analisador a lê de lá. A página do grupo não renderiza nada; a tela mora no layout.
 */
export default function LayoutAnalise({ children }: LayoutProps<"/">) {
  return (
    <Conteudo>
      <header className="pb-5 pt-8 lg:pt-14">
        <h1 className="text-titulo-1 font-bold tracking-tight text-rotulo">Qual ativo você quer analisar?</h1>
        <p className="mt-1 text-subtitulo text-rotulo-2">Escreva como falaria com um assessor: tipo, emissor, taxa, liquidez e vencimento. Ticker e nome também valem.</p>
      </header>
      <Analisador />
      {children}
    </Conteudo>
  );
}
