/**
 * Cliente da SQL Statement API do Databricks (só no servidor).
 *
 * - Consultas parametrizadas (`:nome`), nunca com valor concatenado no SQL.
 * - Espera até 30 s na própria requisição e depois consulta o estado, até o tempo máximo.
 * - Converte o resultado (JSON_ARRAY, tudo texto) em objetos com tipos JavaScript.
 *
 * Autenticação: `DATABRICKS_TOKEN`. Em desenvolvimento, sem token, usa o perfil do Databricks CLI
 * (`DATABRICKS_CONFIG_PROFILE`), que já está autenticado na máquina; `DATABRICKS_CLI` aponta o
 * executável quando ele não está no PATH.
 */

import "server-only";

import { execFile } from "node:child_process";
import { promisify } from "node:util";

const executar = promisify(execFile);

export class ErroDatabricks extends Error {
  constructor(
    message: string,
    readonly detalhe?: string,
  ) {
    super(message);
    this.name = "ErroDatabricks";
  }
}

export type ValorParametro = string | number | boolean | null;

interface Coluna {
  name: string;
  type_name: string;
}

interface RespostaStatement {
  statement_id: string;
  status: { state: string; error?: { message?: string } };
  manifest?: { schema: { columns: Coluna[] } };
  result?: { data_array?: (string | null)[][]; next_chunk_internal_link?: string };
}

const TEMPO_MAXIMO_MS = 50_000;
const NOME_CATALOGO = /^[a-z_][a-z0-9_]*$/;

function config() {
  const host = process.env.DATABRICKS_HOST?.replace(/\/$/, "");
  const warehouseId = process.env.DATABRICKS_WAREHOUSE_ID;
  const catalogo = process.env.DATABRICKS_CATALOG ?? "arko";
  if (!host || !warehouseId) {
    throw new ErroDatabricks("Databricks não configurado: defina DATABRICKS_HOST e DATABRICKS_WAREHOUSE_ID.");
  }
  if (!NOME_CATALOGO.test(catalogo)) throw new ErroDatabricks(`Nome de catálogo inválido: ${catalogo}`);
  return { host, warehouseId, catalogo };
}

/** Nome do catálogo, validado, para montar nomes de tabela (identificadores não podem ser parâmetros). */
export function catalogo(): string {
  return config().catalogo;
}

let tokenCli: { valor: string; expiraEm: number } | null = null;

async function token(): Promise<string> {
  if (process.env.DATABRICKS_TOKEN) return process.env.DATABRICKS_TOKEN;
  const perfil = process.env.DATABRICKS_CONFIG_PROFILE;
  if (process.env.NODE_ENV === "production" || !perfil) {
    throw new ErroDatabricks("Databricks não configurado: defina DATABRICKS_TOKEN.");
  }
  if (tokenCli && tokenCli.expiraEm > Date.now() + 60_000) return tokenCli.valor;
  const cli = process.env.DATABRICKS_CLI ?? "databricks";
  const { stdout } = await executar(cli, ["auth", "token", "--profile", perfil], { timeout: 20_000 });
  const resposta = JSON.parse(stdout) as { access_token: string; expiry?: string };
  tokenCli = {
    valor: resposta.access_token,
    expiraEm: resposta.expiry ? Date.parse(resposta.expiry) : Date.now() + 30 * 60_000,
  };
  return tokenCli.valor;
}

async function chamar<T>(caminho: string, init: RequestInit = {}): Promise<T> {
  const { host } = config();
  const resposta = await fetch(`${host}${caminho}`, {
    ...init,
    headers: { Authorization: `Bearer ${await token()}`, "Content-Type": "application/json", ...init.headers },
    cache: "no-store",
  });
  if (!resposta.ok) {
    const corpo = await resposta.text();
    throw new ErroDatabricks(`Databricks respondeu HTTP ${resposta.status}.`, corpo.slice(0, 500));
  }
  return (await resposta.json()) as T;
}

function tipoParametro(valor: ValorParametro): string {
  if (typeof valor === "number") return Number.isInteger(valor) ? "BIGINT" : "DOUBLE";
  if (typeof valor === "boolean") return "BOOLEAN";
  return "STRING";
}

function converter(valor: string | null, tipo: string): unknown {
  if (valor === null) return null;
  switch (tipo) {
    case "BYTE":
    case "SHORT":
    case "INT":
    case "LONG":
    case "BIGINT":
    case "FLOAT":
    case "DOUBLE":
    case "DECIMAL":
      return Number(valor);
    case "BOOLEAN":
      return valor === "true";
    case "ARRAY":
    case "MAP":
    case "STRUCT":
      return JSON.parse(valor);
    default:
      return valor;
  }
}

/**
 * Executa uma consulta e devolve as linhas como objetos. Use `:nome` no SQL e passe os valores em
 * `parametros`. Para nomes de tabela, use `tabela("gold", "dim_fii")`.
 */
export async function consultar<T = Record<string, unknown>>(
  sql: string,
  parametros: Record<string, ValorParametro> = {},
): Promise<T[]> {
  const { warehouseId } = config();
  const inicio = Date.now();
  let resposta = await chamar<RespostaStatement>("/api/2.0/sql/statements", {
    method: "POST",
    body: JSON.stringify({
      statement: sql,
      warehouse_id: warehouseId,
      wait_timeout: "30s",
      on_wait_timeout: "CONTINUE",
      format: "JSON_ARRAY",
      disposition: "INLINE",
      parameters: Object.entries(parametros).map(([name, value]) => ({
        name,
        value: value === null ? null : String(value),
        type: tipoParametro(value),
      })),
    }),
  });

  while (resposta.status.state === "PENDING" || resposta.status.state === "RUNNING") {
    if (Date.now() - inicio > TEMPO_MAXIMO_MS) {
      await chamar(`/api/2.0/sql/statements/${resposta.statement_id}/cancel`, { method: "POST" }).catch(() => undefined);
      throw new ErroDatabricks("A consulta ao Databricks passou do tempo máximo.");
    }
    await new Promise((r) => setTimeout(r, 1000));
    resposta = await chamar<RespostaStatement>(`/api/2.0/sql/statements/${resposta.statement_id}`);
  }

  if (resposta.status.state !== "SUCCEEDED") {
    throw new ErroDatabricks(
      `A consulta ao Databricks terminou em ${resposta.status.state}.`,
      resposta.status.error?.message,
    );
  }

  const colunas = resposta.manifest?.schema.columns ?? [];
  const linhas: (string | null)[][] = [...(resposta.result?.data_array ?? [])];
  let proximo = resposta.result?.next_chunk_internal_link;
  while (proximo) {
    const parte = await chamar<{ data_array?: (string | null)[][]; next_chunk_internal_link?: string }>(proximo);
    linhas.push(...(parte.data_array ?? []));
    proximo = parte.next_chunk_internal_link;
  }

  return linhas.map(
    (linha) => Object.fromEntries(colunas.map((c, i) => [c.name, converter(linha[i], c.type_name)])) as T,
  );
}

export type EstadoWarehouse = "RUNNING" | "STARTING" | "STOPPED" | "STOPPING" | "DELETING" | "DELETED";

/**
 * Estado do SQL Warehouse (`GET /api/2.0/sql/warehouses/{id}`), sem ligá-lo. Fora de `RUNNING`, a
 * próxima consulta espera o warehouse subir (7 a 30 s); a tela usa isso para mostrar a espera
 * completa só quando ela vai acontecer. Funciona com o token de escopo `sql`.
 */
export async function estadoWarehouse(): Promise<EstadoWarehouse> {
  const { warehouseId } = config();
  const resposta = await chamar<{ state: EstadoWarehouse }>(`/api/2.0/sql/warehouses/${encodeURIComponent(warehouseId)}`, {
    signal: AbortSignal.timeout(4000),
  });
  return resposta.state;
}

/** Nome completo de uma tabela no catálogo configurado. */
export function tabela(schema: "bronze" | "silver" | "gold" | "config" | "ops", nome: string): string {
  if (!/^[a-z_][a-z0-9_]*$/.test(nome)) throw new ErroDatabricks(`Nome de tabela inválido: ${nome}`);
  return `${catalogo()}.${schema}.${nome}`;
}
