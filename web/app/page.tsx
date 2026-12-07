import { Analisador } from "@/components/analise/Analisador";
import { Conteudo } from "@/components/casca/Casca";

export default function Home() {
  return (
    <Conteudo>
      <header className="pb-5 pt-8 lg:pt-14">
        <h1 className="text-titulo-1 font-bold tracking-tight text-rotulo">Qual ativo você quer analisar?</h1>
        <p className="mt-1 text-subtitulo text-rotulo-2">Escreva como falaria com um assessor: tipo, emissor, taxa, liquidez e vencimento. Ticker e nome também valem.</p>
      </header>
      <Analisador />
    </Conteudo>
  );
}
