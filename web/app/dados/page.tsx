import { CircleCheck, CircleX, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { CabecalhoPagina, Conteudo } from "@/components/casca/Casca";
import { Aviso } from "@/components/ui/Aviso";
import { EsqueletoSecao } from "@/components/ui/Esqueleto";
import { Linha, Secao } from "@/components/ui/ListaAgrupada";
import { catalogo } from "@/lib/dados/databricks";
import { tabelasDoCatalogo, ultimaQualidade, ultimasColetas, type LinhaQualidade } from "@/lib/dados/painel";
import { dataHora, formatarInteiro, tamanhoArquivo } from "@/lib/formato";

export const metadata: Metadata = { title: "Dados" };

/** Nome e origem de cada fonte do coletor (etl/coleta.py). */
const FONTES: Record<string, { nome: string; origem: string }> = {
  seeds: { nome: "Seeds do repositório", origem: "Regras, parâmetros, objetivos e apelidos de emissores (etl/seeds)" },
  sgs: { nome: "CDI, Selic e IPCA", origem: "Banco Central, SGS (séries 12, 11 e 433)" },
  tesouro: { nome: "Títulos públicos", origem: "Tesouro Transparente, preços e taxas do Tesouro Direto" },
  bcb_ifdata: { nome: "Instituições financeiras", origem: "Banco Central, IF.data (segmento prudencial S1–S5)" },
  cvm_fi_cadastro: { nome: "Cadastro de fundos", origem: "CVM, registro de fundos e classes" },
  cvm_fi_extrato: { nome: "Extrato de fundos", origem: "CVM, extrato de informações (resgate, taxas, aplicação mínima)" },
  cvm_fi_inf_diario: { nome: "Cotas diárias de fundos", origem: "CVM, informe diário (37 meses, coleta incremental)" },
  cvm_fii_mensal: { nome: "FIIs, informe mensal", origem: "CVM, patrimônio, cotistas e segmento" },
  cvm_fii_trimestral: { nome: "FIIs, informe trimestral", origem: "CVM, imóveis, estados e inquilinos" },
  cvm_cia_cadastro: { nome: "Companhias abertas", origem: "CVM, cadastro e setor" },
  cvm_cia_fca: { nome: "Valores mobiliários", origem: "CVM, FCA (tickers e segmento de listagem)" },
  cvm_cia_dfp: { nome: "Balanços", origem: "CVM, DFP (DRE, balanço e composição do capital)" },
  cotacoes: { nome: "Cotações e proventos", origem: "Yahoo Finance, 5 anos (ações, FIIs, Ibovespa e XFIX11)" },
};

function IconeQualidade({ linha }: { linha: LinhaQualidade }) {
  if (linha.status === "ok") return <CircleCheck aria-label="Passou" className="size-5 text-positivo" strokeWidth={2.2} />;
  if (linha.severidade === "falha") return <CircleX aria-label="Falhou" className="size-5 text-negativo" strokeWidth={2.2} />;
  return <TriangleAlert aria-label="Aviso" className="size-5 text-atencao" strokeWidth={2.2} />;
}

async function ConteudoDados() {
  await connection();
  let dados;
  try {
    const [coletas, qualidade, tabelas] = await Promise.all([ultimasColetas(), ultimaQualidade(), tabelasDoCatalogo()]);
    dados = { coletas, qualidade, tabelas };
  } catch (erro) {
    console.error(erro);
    return (
      <Aviso tipo="erro" titulo="Não consegui ler o estado dos dados">
        O Databricks não respondeu. Recarregue a página em alguns segundos.
      </Aviso>
    );
  }
  const { coletas, qualidade, tabelas } = dados;
  const problemas = qualidade.filter((q) => q.status !== "ok");
  const falhas = problemas.filter((q) => q.severidade === "falha");
  const execucao = qualidade[0];
  const esquemas = [...new Set(tabelas.map((t) => t.esquema))];
  // Sem problemas, a lista mostra tudo; com problemas, as aprovadas ficam recolhidas.
  const mostrarAprovadas = problemas.length === 0;
  const ordemFontes = Object.keys(FONTES);
  coletas.sort((a, b) => ordemFontes.indexOf(a.fonte) - ordemFontes.indexOf(b.fonte));

  return (
    <div className="flex flex-col gap-8">
      {execucao ? (
        <Aviso
          tipo={falhas.length ? "erro" : problemas.length ? "atencao" : "info"}
          titulo={
            falhas.length
              ? `${falhas.length} checagens de qualidade falharam`
              : problemas.length
                ? `${qualidade.length - problemas.length} de ${qualidade.length} checagens passaram, ${problemas.length} com aviso`
                : `Todas as ${qualidade.length} checagens de qualidade passaram`
          }
        >
          Última execução do Job <code className="font-mono">etl_arko</code> em {dataHora(execucao.executado_em)}.
        </Aviso>
      ) : (
        <Aviso tipo="atencao" titulo="Nenhuma execução de qualidade registrada">
          Rode o ETL (etl/executar.py) para preencher <code className="font-mono">ops.dq_resultados</code>.
        </Aviso>
      )}

      <Secao titulo="Fontes" rodape="O coletor roda fora do Databricks (o serverless não acessa a internet) e envia os arquivos para o Volume bronze.landing.">
        {coletas.map((c) => {
          const fonte = FONTES[c.fonte];
          return (
            <Linha
              key={c.fonte}
              rotulo={fonte?.nome ?? c.fonte}
              detalhe={`${fonte?.origem ?? c.fonte} · ${formatarInteiro(c.arquivos)} ${c.arquivos === 1 ? "arquivo" : "arquivos"}, ${tamanhoArquivo(c.bytes)} na última coleta`}
              valor={dataHora(c.coletado_em)}
            />
          );
        })}
      </Secao>

      <Secao titulo="Qualidade (última execução)" rodape="Falha derruba o Job; aviso só registra. Checagens em etl/notebooks/50_qualidade.py.">
        <ul>
          {[...problemas, ...(mostrarAprovadas ? qualidade.filter((q) => q.status === "ok") : [])].map((q) => (
            <li key={`${q.tabela}-${q.checagem}`} className="linha flex gap-3 pl-4">
              <span className="mt-3 shrink-0">
                <IconeQualidade linha={q} />
              </span>
              <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 border-separador py-3 pr-4 [.linha+.linha>&]:border-t">
                <div className="min-w-0">
                  <p className="text-corpo text-rotulo">{q.checagem}</p>
                  <p className="break-all font-mono text-legenda text-rotulo-2">{q.tabela.replace(`${catalogo()}.`, "")}</p>
                  {q.status !== "ok" && q.detalhe ? <p className="mt-1 line-clamp-3 break-words text-nota text-rotulo-2" title={q.detalhe}>Exemplos: {q.detalhe}</p> : null}
                </div>
                <span className="numeros text-subtitulo text-rotulo-2">
                  {formatarInteiro(q.qtd_ocorrencias)} {q.qtd_ocorrencias === 1 ? "ocorrência" : "ocorrências"}
                </span>
              </div>
            </li>
          ))}
        </ul>
        {!mostrarAprovadas ? (
          <details className="border-t border-separador px-4">
            <summary className="flex min-h-alvo cursor-pointer items-center text-subtitulo text-destaque">
              {qualidade.length - problemas.length} checagens aprovadas
            </summary>
            <ul className="pb-2">
              {qualidade
                .filter((q) => q.status === "ok")
                .map((q) => (
                  <li key={`${q.tabela}-${q.checagem}`} className="flex items-center gap-2 py-1 text-subtitulo text-rotulo">
                    <CircleCheck aria-label="Passou" className="size-4 shrink-0 text-positivo" strokeWidth={2.4} />
                    <span className="min-w-0">
                      {q.checagem} <span className="font-mono text-legenda text-rotulo-2">{q.tabela.replace(`${catalogo()}.`, "")}</span>
                    </span>
                  </li>
                ))}
            </ul>
          </details>
        ) : null}
      </Secao>

      {esquemas.map((esquema) => (
        <Secao key={esquema} titulo={`Tabelas · ${esquema}`}>
          {tabelas
            .filter((t) => t.esquema === esquema)
            .map((t) => (
              <Linha
                key={t.nome}
                rotulo={<code className="font-mono text-subtitulo">{t.nome}</code>}
                detalhe={t.comentario ?? undefined}
                valor={t.alterada_em ? dataHora(t.alterada_em) : undefined}
              />
            ))}
        </Secao>
      ))}
    </div>
  );
}

export default function Pagina() {
  return (
    <Conteudo>
      <CabecalhoPagina titulo="Dados" subtitulo={`Fontes, qualidade e tabelas do catálogo ${process.env.DATABRICKS_CATALOG ?? "arko"} no Databricks.`} />
      <Suspense
        fallback={
          <div className="flex flex-col gap-8">
            <EsqueletoSecao linhas={2} />
            <EsqueletoSecao linhas={6} />
          </div>
        }
      >
        <ConteudoDados />
      </Suspense>
    </Conteudo>
  );
}
