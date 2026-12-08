#!/usr/bin/env node
/**
 * Baixa e guarda os logos das ações e FIIs da base (pré-armazenados em public/logos/ticker).
 *
 *   node scripts/logos.mjs            # só os tickers novos (sem arquivo e sem 404 anterior)
 *   node scripts/logos.mjs --todos    # baixa de novo todos
 *
 * 1. Lista os tickers no Databricks (gold.dim_acao e gold.dim_fii), mais os tickers que
 *    lib/logos/marcas.json usa como logo de banco ou gestora.
 * 2. Baixa https://icons.brapi.dev/icons/<TICKER>.svg (404 = sem logo).
 * 3. Valida cada arquivo antes de gravar: SVG de verdade, até 60 KB, sem script, sem atributo
 *    de evento, sem foreignObject, sem link externo. O que falha é descartado e listado.
 * 4. Gera lib/logos/tickers.json com os tickers que têm logo.
 * 5. Descobre o logo de cada gestora pelos FIIs dela e gera lib/logos/gestoras.json.
 *
 * Usa DATABRICKS_TOKEN ou, sem ele, o perfil do Databricks CLI de .env.local (como os testes).
 */

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PASTA = path.join(RAIZ, "public", "logos", "ticker");
const INDICE = path.join(RAIZ, "lib", "logos", "tickers.json");
const GESTORAS = path.join(RAIZ, "lib", "logos", "gestoras.json");
const MARCAS = path.join(RAIZ, "lib", "logos", "marcas.json");
// Tickers que a fonte respondeu 404: não são tentados de novo, a menos que se rode com --todos.
const SEM_LOGO = path.join(RAIZ, "lib", "logos", "sem-logo.json");
const FONTE = (ticker) => `https://icons.brapi.dev/icons/${ticker}.svg`;
const TAMANHO_MAXIMO = 60_000;
const PARALELO = 6;
const TICKER = /^[A-Z][A-Z0-9]{3}\d{1,2}$/;

function ambiente() {
  const local = existsSync(path.join(RAIZ, ".env.local")) ? readFileSync(path.join(RAIZ, ".env.local"), "utf8").split(/\r?\n/) : [];
  const ler = (nome) =>
    process.env[nome] ??
    local
      .find((l) => l.startsWith(`${nome}=`))
      ?.slice(nome.length + 1)
      .trim();
  const token =
    ler("DATABRICKS_TOKEN") ||
    JSON.parse(execFileSync(ler("DATABRICKS_CLI") || "databricks", ["auth", "token", "--profile", ler("DATABRICKS_CONFIG_PROFILE")], { encoding: "utf8" }))
      .access_token;
  return { host: ler("DATABRICKS_HOST").replace(/\/$/, ""), warehouse: ler("DATABRICKS_WAREHOUSE_ID"), catalogo: ler("DATABRICKS_CATALOG") || "arko", token };
}

async function sql({ host, warehouse, token }, statement) {
  const resposta = await fetch(`${host}/api/2.0/sql/statements`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ warehouse_id: warehouse, statement, wait_timeout: "50s", format: "JSON_ARRAY", disposition: "INLINE" }),
  });
  const corpo = await resposta.json();
  if (corpo.status?.state !== "SUCCEEDED") throw new Error(`Databricks: ${JSON.stringify(corpo.status)}`);
  return corpo.result?.data_array ?? [];
}

const tickersDaBase = async (conexao) =>
  (await sql(conexao, `SELECT ticker FROM ${conexao.catalogo}.gold.dim_acao UNION SELECT ticker FROM ${conexao.catalogo}.gold.dim_fii`)).map(([t]) => t);

/** Mesma normalização de lib/logos (minúsculas, sem acento, só letras, números e espaço). */
const normalizar = (texto) =>
  texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Logo de cada gestora, descoberto pelos FIIs dela: os ícones de FII da fonte são o logo da gestora
 * (todos os FIIs da Kinea têm o mesmo ícone, por exemplo). Só vale quando pelo menos dois FIIs da
 * gestora têm exatamente o mesmo arquivo e ele é o da maioria dos FIIs dela com ícone. O resultado
 * (gestora normalizada → ticker de referência) serve aos FIIs sem ícone próprio e aos fundos da gestora.
 */
async function logosDasGestoras(conexao, comLogo) {
  const linhas = await sql(conexao, `SELECT ticker, gestor_nome FROM ${conexao.catalogo}.gold.dim_fii WHERE gestor_nome IS NOT NULL`);
  const porGestora = new Map();
  for (const [ticker, gestor] of linhas) {
    if (!comLogo.has(ticker)) continue;
    const hash = createHash("md5").update(readFileSync(path.join(PASTA, `${ticker}.svg`))).digest("hex");
    const chave = normalizar(gestor);
    if (!porGestora.has(chave)) porGestora.set(chave, new Map());
    const hashes = porGestora.get(chave);
    hashes.set(hash, [...(hashes.get(hash) ?? []), ticker]);
  }
  const resultado = {};
  for (const [gestora, hashes] of [...porGestora].sort(([a], [b]) => a.localeCompare(b))) {
    const total = [...hashes.values()].reduce((s, t) => s + t.length, 0);
    const [maior] = [...hashes.values()].sort((a, b) => b.length - a.length);
    if (maior.length >= 2 && maior.length * 2 > total) resultado[gestora] = maior.sort()[0];
  }
  return resultado;
}

/** Motivo para recusar o arquivo, ou null se ele é um SVG seguro. */
function problema(texto) {
  if (texto.length > TAMANHO_MAXIMO) return "grande demais";
  if (!/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(texto)) return "não é SVG";
  if (/<script|<foreignObject|<!ENTITY|javascript:/i.test(texto)) return "conteúdo ativo";
  if (/\son[a-z]+\s*=/i.test(texto)) return "atributo de evento";
  if (/(xlink:)?href\s*=\s*["'](?!#)/i.test(texto)) return "link externo";
  return null;
}

async function baixar(ticker) {
  const resposta = await fetch(FONTE(ticker), { headers: { "User-Agent": "recomendador-de-ativos/1.0" } });
  if (resposta.status === 404) return { ticker, situacao: "sem logo" };
  if (!resposta.ok) return { ticker, situacao: `HTTP ${resposta.status}` };
  const texto = await resposta.text();
  const motivo = problema(texto);
  if (motivo) return { ticker, situacao: `recusado: ${motivo}` };
  writeFileSync(path.join(PASTA, `${ticker}.svg`), texto);
  return { ticker, situacao: "ok" };
}

async function main() {
  const todos = process.argv.includes("--todos");
  mkdirSync(PASTA, { recursive: true });
  mkdirSync(path.dirname(INDICE), { recursive: true });

  const marcas = existsSync(MARCAS) ? JSON.parse(readFileSync(MARCAS, "utf8")) : [];
  const conexao = ambiente();
  const daBase = await tickersDaBase(conexao);
  const tickers = [...new Set([...daBase, ...marcas.map((m) => m.ticker).filter(Boolean)])].filter((t) => TICKER.test(t)).sort();
  const semLogoAntes = new Set(!todos && existsSync(SEM_LOGO) ? JSON.parse(readFileSync(SEM_LOGO, "utf8")) : []);
  const pendentes = tickers.filter((t) => todos || (!existsSync(path.join(PASTA, `${t}.svg`)) && !semLogoAntes.has(t)));
  console.log(`${tickers.length} tickers; ${pendentes.length} para baixar.`);

  const resultados = [];
  for (let i = 0; i < pendentes.length; i += PARALELO) {
    resultados.push(...(await Promise.all(pendentes.slice(i, i + PARALELO).map(baixar))));
    process.stdout.write(`\r${Math.min(i + PARALELO, pendentes.length)}/${pendentes.length}`);
  }
  console.log();

  const contagem = {};
  for (const r of resultados) contagem[r.situacao] = (contagem[r.situacao] ?? 0) + 1;
  console.log(contagem);
  for (const r of resultados.filter((r) => r.situacao.startsWith("recusado") || r.situacao.startsWith("HTTP"))) console.log(" ", r.ticker, r.situacao);

  const comLogo = readdirSync(PASTA)
    .filter((f) => f.endsWith(".svg"))
    .map((f) => f.slice(0, -4))
    .sort();
  writeFileSync(INDICE, `${JSON.stringify(comLogo)}\n`);
  const semLogo = new Set([...semLogoAntes, ...resultados.filter((r) => r.situacao === "sem logo").map((r) => r.ticker)]);
  writeFileSync(SEM_LOGO, `${JSON.stringify([...semLogo].filter((t) => !comLogo.includes(t)).sort())}\n`);
  console.log(`${comLogo.length} tickers com logo em lib/logos/tickers.json.`);

  const gestoras = await logosDasGestoras(conexao, new Set(comLogo));
  writeFileSync(GESTORAS, `${JSON.stringify(gestoras, null, 1)}\n`);
  console.log(`${Object.keys(gestoras).length} gestoras com logo descoberto pelos FIIs em lib/logos/gestoras.json.`);
}

main().catch((erro) => {
  console.error(erro);
  process.exit(1);
});
