/**
 * Resposta da análise: veredito, objetivo, regras citadas por nome, fundamentos, gráfico e DY.
 * Só apresenta o que veio de POST /api/analisar; nenhuma decisão é tomada aqui.
 */

import { CircleCheck, CircleDashed, CircleMinus, CircleX, Target, TriangleAlert } from "lucide-react";
import type { Ref } from "react";

import { Aviso } from "@/components/ui/Aviso";
import { Linha, Secao } from "@/components/ui/ListaAgrupada";
import { LogoAtivo } from "@/components/ui/LogoAtivo";
import { SeloVeredito } from "@/components/ui/SeloVeredito";
import type { RespostaAnalise } from "@/lib/dados/analisar";
import type { Classe, Efeito, ResultadoRegra } from "@/lib/engine/tipos";
import { dataCurta, formatarInteiro, formatarNumero, formatarReais, percentual } from "@/lib/formato";

import { GraficoRentabilidade } from "./GraficoRentabilidade";

const NOME_CLASSE: Record<Classe, string> = {
  RF_BANCARIA: "Renda fixa bancária",
  TITULO_PUBLICO: "Título público",
  CREDITO_PRIVADO: "Crédito privado",
  FUNDO: "Fundo de investimento",
  FII: "Fundo imobiliário",
  ACAO: "Ação",
  POUPANCA: "Poupança",
  COE: "COE",
};

const NOME_EFEITO: Record<Efeito, string> = {
  veta: "Veto",
  condiciona: "Condição",
  objetivo: "Objetivo",
  informa: "Informativa",
};

function iconeRegra(regra: ResultadoRegra) {
  if (regra.status === "nao_avaliada") return { Icone: CircleDashed, cor: "text-neutro", texto: "Não avaliada" };
  if (regra.status === "atende") return { Icone: CircleCheck, cor: "text-positivo", texto: "Atende" };
  if (regra.efeito === "veta") return { Icone: CircleX, cor: "text-negativo", texto: "Viola" };
  if (regra.efeito === "condiciona") return { Icone: TriangleAlert, cor: "text-atencao", texto: "Viola" };
  return { Icone: CircleMinus, cor: "text-neutro", texto: "Não se aplica" };
}

function LinhaRegra({ regra }: { regra: ResultadoRegra }) {
  const { Icone, cor, texto } = iconeRegra(regra);
  return (
    <li className="linha flex gap-3 pl-4">
      <Icone aria-hidden className={`mt-3.5 size-5 shrink-0 ${cor}`} strokeWidth={2.2} />
      <div className="min-w-0 flex-1 border-separador py-3 pr-4 [.linha+.linha>&]:border-t">
        <p className="text-manchete font-semibold text-rotulo">
          <span className="sr-only">{texto}: </span>
          {regra.nome}
        </p>
        <p className="text-nota text-rotulo-2">
          Seção {regra.secao} · {NOME_EFEITO[regra.efeito]} · <span aria-hidden>{texto}</span>
        </p>
        <p className="mt-1 text-subtitulo text-rotulo">{regra.mensagem}</p>
        {regra.status === "viola" && regra.alternativa ? (
          <p className="mt-1 text-subtitulo text-rotulo-2">
            <span className="font-semibold text-rotulo">Alternativa: </span>
            {regra.alternativa}
          </p>
        ) : null}
      </div>
    </li>
  );
}

const ordemRegra = (r: ResultadoRegra) => (r.decisiva ? 0 : r.status === "viola" ? 1 : r.status === "atende" ? 2 : 3);

export function Resultado({ resposta, titulo }: { resposta: RespostaAnalise; titulo?: Ref<HTMLHeadingElement> }) {
  const { analise, ativo, grafico, dividendYield: dy } = resposta;
  const regras = [...analise.regras].sort((a, b) => ordemRegra(a) - ordemRegra(b));
  const decisivas = regras.filter((r) => r.decisiva);
  const outras = regras.filter((r) => !r.decisiva);
  // Alternativas já citadas junto da regra violada não se repetem na lista.
  const citadas = new Set(decisivas.filter((r) => r.status === "viola").map((r) => r.alternativa));
  const alternativas = analise.veredito === "RECOMENDA" ? [] : analise.alternativas.filter((a) => !citadas.has(a));

  return (
    <article aria-labelledby="titulo-resultado" className="flex flex-col gap-8">
      {/* Veredito e objetivo */}
      <section className="rounded-grupo bg-celula p-5">
        {resposta.logo ? (
          <div className="mb-3">
            <LogoAtivo logo={resposta.logo} tamanho={44} />
          </div>
        ) : null}
        <p className="text-nota uppercase tracking-wide text-rotulo-2">{analise.classe ? NOME_CLASSE[analise.classe] : "Classe não identificada"}</p>
        <h2 id="titulo-resultado" ref={titulo} tabIndex={-1} className="mt-0.5 text-titulo-2 font-bold tracking-tight text-rotulo outline-none">
          {ativo?.nome ?? resposta.consulta}
        </h2>
        {ativo && ativo.nome !== resposta.consulta ? <p className="text-subtitulo text-rotulo-2">Você digitou: “{resposta.consulta}”</p> : null}
        <div className="mt-4">
          <SeloVeredito veredito={analise.veredito} tamanho="grande" />
        </div>
        <p className="mt-3 text-corpo text-rotulo">{analise.resumo}</p>
        <div className="mt-4 flex gap-3 rounded-controle bg-preenchimento-3 p-3">
          <Target aria-hidden className="mt-0.5 size-5 shrink-0 text-destaque" strokeWidth={2.2} />
          {analise.objetivo ? (
            <div>
              <p className="text-manchete font-semibold text-rotulo">
                Objetivo: {analise.objetivo.nome} <span className="font-normal text-rotulo-2">({analise.objetivo.ordem}º na ordem de alocação)</span>
              </p>
              <p className="text-subtitulo text-rotulo-2">{analise.objetivo.descricao}</p>
            </div>
          ) : (
            <div>
              <p className="text-manchete font-semibold text-rotulo">Nenhum objetivo da filosofia</p>
              <p className="text-subtitulo text-rotulo-2">Este ativo não cumpre o papel de nenhum objetivo da ordem de alocação.</p>
            </div>
          )}
        </div>
      </section>

      {resposta.avisos.length ? (
        <Aviso tipo="atencao" titulo={resposta.avisos.length === 1 ? "Atenção" : `${resposta.avisos.length} pontos de atenção`}>
          <ul className="list-disc pl-4">
            {resposta.avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </Aviso>
      ) : null}

      {/* Regras citadas */}
      {decisivas.length ? (
        <Secao titulo="Regras que decidiram" rodape="Regras da filosofia lidas de config.regras no Databricks.">
          <ul>
            {decisivas.map((r) => (
              <LinhaRegra key={r.id} regra={r} />
            ))}
          </ul>
        </Secao>
      ) : null}

      {alternativas.length ? (
        <Secao titulo="Alternativas dentro da filosofia">
          <ul>
            {alternativas.map((a) => (
              <li key={a} className="linha flex pl-4">
                <p className="flex-1 border-separador py-3 pr-4 text-corpo text-rotulo [.linha+.linha>&]:border-t">{a}</p>
              </li>
            ))}
          </ul>
        </Secao>
      ) : null}

      {outras.length ? (
        <details className="group">
          <summary className="flex min-h-alvo cursor-pointer items-center px-4 text-subtitulo text-destaque">
            Outras regras avaliadas ({outras.length})
          </summary>
          <div className="overflow-hidden rounded-grupo bg-celula">
            <ul>
              {outras.map((r) => (
                <LinhaRegra key={r.id} regra={r} />
              ))}
            </ul>
          </div>
        </details>
      ) : null}

      {/* Fundamentos */}
      {resposta.fundamentos.length ? (
        <Secao titulo="Fundamentos" definicoes>
          {resposta.fundamentos.map((f, i) => (
            <Linha key={`${f.rotulo}-${i}`} rotulo={f.rotulo} valor={f.valor} definicao />
          ))}
        </Secao>
      ) : null}

      {/* Dividend yield */}
      {dy ? (
        <Secao
          titulo="Dividend yield (12 meses)"
          rodape={`${formatarInteiro(dy.pagamentos12m)} pagamentos somando ${formatarReais(dy.proventos12m)} por cota, sobre o preço de ${formatarReais(dy.preco)} em ${dataCurta(dy.dataPreco)}.`}
        >
          <p className="px-4 py-3 text-titulo-1 font-bold text-rotulo">{percentual(dy.valor)}</p>
        </Secao>
      ) : analise.classe === "FII" || analise.classe === "ACAO" ? (
        <Secao titulo="Dividend yield (12 meses)">
          <p className="px-4 py-3 text-corpo text-rotulo-2">Sem proventos registrados nos últimos 12 meses.</p>
        </Secao>
      ) : null}

      {/* Rentabilidade */}
      {grafico ? (
        <Secao titulo={`Rentabilidade contra ${grafico.benchmark}`} rodape={grafico.explicacao}>
          {grafico.simulado ? (
            <p className="mx-4 mt-4 inline-flex rounded-full bg-atencao-suave px-2.5 py-0.5 text-nota font-semibold text-atencao">Simulação</p>
          ) : null}
          <GraficoRentabilidade grafico={grafico} />
        </Secao>
      ) : analise.classe ? (
        <Secao titulo="Rentabilidade">
          <p className="px-4 py-3 text-corpo text-rotulo-2">Sem histórico de preços na base para montar o gráfico deste ativo.</p>
        </Secao>
      ) : null}

      <footer className="px-4 text-nota text-rotulo-2">
        <p>
          Dados do Databricks em {dataCurta(resposta.dataReferencia)}, respondido em {formatarNumero(resposta.duracaoMs / 1000)} s.
        </p>
        {resposta.fontes.length ? (
          <p className="mt-1 break-words">
            Tabelas consultadas: <span className="font-mono text-legenda">{resposta.fontes.join(", ")}</span>
          </p>
        ) : null}
      </footer>
    </article>
  );
}
