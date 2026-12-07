/**
 * Consultas das telas Regras e Dados: parâmetros da filosofia, coletas por fonte, resultado das
 * checagens de qualidade e o catálogo de tabelas. Tudo lido do Databricks na hora.
 */

import "server-only";

import { catalogo, consultar, tabela } from "./databricks";

export interface LinhaParametro {
  chave: string;
  valor: string;
  tipo: string;
  secao: string;
  descricao: string;
}

export function parametrosDetalhados(): Promise<LinhaParametro[]> {
  return consultar<LinhaParametro>(`SELECT chave, valor, tipo, secao, descricao FROM ${tabela("config", "parametros")} ORDER BY secao, chave`);
}

export interface LinhaColeta {
  fonte: string;
  coleta_id: string;
  coletado_em: string;
  arquivos: number;
  bytes: number;
  coletas: number;
}

/** Última coleta de cada fonte (arquivos enviados ao Volume pelo coletor). */
export function ultimasColetas(): Promise<LinhaColeta[]> {
  return consultar<LinhaColeta>(
    `WITH por_coleta AS (
       SELECT fonte, coleta_id, max(coletado_em) AS coletado_em, count(*) AS arquivos, sum(bytes) AS bytes
         FROM ${tabela("bronze", "coleta_manifesto")}
        GROUP BY fonte, coleta_id
     ), ordenadas AS (
       SELECT *, row_number() OVER (PARTITION BY fonte ORDER BY coletado_em DESC) AS n,
              count(*) OVER (PARTITION BY fonte) AS coletas
         FROM por_coleta
     )
     SELECT fonte, coleta_id, coletado_em, arquivos, bytes, coletas FROM ordenadas WHERE n = 1 ORDER BY fonte`,
  );
}

export interface LinhaQualidade {
  execucao_id: string;
  executado_em: string;
  tabela: string;
  checagem: string;
  severidade: string;
  status: string;
  qtd_ocorrencias: number;
  detalhe: string | null;
}

/** Checagens de qualidade da última execução do Job. */
export function ultimaQualidade(): Promise<LinhaQualidade[]> {
  const dq = tabela("ops", "dq_resultados");
  return consultar<LinhaQualidade>(
    `SELECT execucao_id, CAST(executado_em AS STRING) AS executado_em, tabela, checagem, severidade, status, qtd_ocorrencias, detalhe
       FROM ${dq}
      WHERE execucao_id = (SELECT max_by(execucao_id, executado_em) FROM ${dq})
      ORDER BY CASE status WHEN 'ok' THEN 1 ELSE 0 END, tabela, checagem`,
  );
}

export interface LinhaTabela {
  esquema: string;
  nome: string;
  comentario: string | null;
  alterada_em: string | null;
}

/** Tabelas do catálogo nas camadas que a aplicação lê (gold e config), com o comentário gravado pelo ETL. */
export function tabelasDoCatalogo(): Promise<LinhaTabela[]> {
  return consultar<LinhaTabela>(
    `SELECT table_schema AS esquema, table_name AS nome, comment AS comentario, CAST(last_altered AS STRING) AS alterada_em
       FROM ${catalogo()}.information_schema.tables
      WHERE table_schema IN ('gold', 'config', 'silver', 'bronze', 'ops')
      ORDER BY CASE table_schema WHEN 'gold' THEN 1 WHEN 'config' THEN 2 WHEN 'silver' THEN 3 WHEN 'bronze' THEN 4 ELSE 5 END, table_name`,
  );
}
