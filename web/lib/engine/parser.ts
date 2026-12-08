/**
 * Interpreta o texto livre digitado ("CDB Banco Inter 110% CDI liquidez diária", "Tesouro IPCA+ 2035",
 * "HGLG11") sem LLM: só expressões regulares e um vocabulário de TIPOS de produto.
 *
 * O vocabulário identifica o tipo do produto (CDB, LCI, Tesouro, fundo...), nunca um ativo
 * específico. Nomes de bancos, fundos e tickers não aparecem aqui: são resolvidos pela busca nas
 * tabelas do Databricks.
 */

import { corrigirVocabulario } from "./aproximacao";
import type { Classe, Indexador, Interpretacao } from "./tipos";

/** Minúsculas, sem acento e com espaços simples. Mantém %, +, / e números. */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[“”"']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function numeroBr(texto: string): number {
  return Number(texto.replace(/\./g, "").replace(",", "."));
}

interface TipoProduto {
  padrao: RegExp;
  produto: string;
  classe: Classe;
  isento?: boolean;
  rendeFacil?: boolean;
}

/** Tipos de produto, em ordem de prioridade (o primeiro que casar vale). */
const TIPOS_PRODUTO: TipoProduto[] = [
  { padrao: /\bpoupanca\b/, produto: "POUPANCA", classe: "POUPANCA" },
  { padrao: /\brende\s*facil\b/, produto: "RENDE_FACIL", classe: "RF_BANCARIA", rendeFacil: true },
  { padrao: /\bcoe\b|certificado de operacoes estruturadas/, produto: "COE", classe: "COE" },
  { padrao: /\btesouro\b|\bntn ?-?[bf]\b|\bltn\b|\blft\b/, produto: "TESOURO", classe: "TITULO_PUBLICO" },
  { padrao: /\blci\b/, produto: "LCI", classe: "RF_BANCARIA", isento: true },
  { padrao: /\blca\b/, produto: "LCA", classe: "RF_BANCARIA", isento: true },
  { padrao: /\blig\b/, produto: "LIG", classe: "RF_BANCARIA", isento: true },
  { padrao: /\bcdb\b/, produto: "CDB", classe: "RF_BANCARIA" },
  { padrao: /\brdb\b/, produto: "RDB", classe: "RF_BANCARIA" },
  { padrao: /\blc\b|letra de cambio/, produto: "LC", classe: "RF_BANCARIA" },
  { padrao: /\bdebentures? incentivadas?\b/, produto: "DEBENTURE_INCENTIVADA", classe: "CREDITO_PRIVADO", isento: true },
  { padrao: /\bdebentures?\b/, produto: "DEBENTURE", classe: "CREDITO_PRIVADO" },
  { padrao: /\bcri\b/, produto: "CRI", classe: "CREDITO_PRIVADO", isento: true },
  { padrao: /\bcra\b/, produto: "CRA", classe: "CREDITO_PRIVADO", isento: true },
  { padrao: /\bfii\b|fundo imobiliario|fundo de investimento imobiliario/, produto: "FII", classe: "FII" },
  { padrao: /\bfundos?\b|\bfic\b|\bfif\b|\bfidc\b|\bfip\b|\bmultimercado\b/, produto: "FUNDO", classe: "FUNDO" },
  // "ação Vale", "ações do Itaú": a busca procura o nome entre as ações listadas.
  { padrao: /\bac(ao|oes)\b/, produto: "ACAO", classe: "ACAO" },
];

/** Tipos de título do Tesouro, como aparecem em `config.titulos_publicos_tipos`. */
const TIPOS_TESOURO: { padrao: RegExp; tipo: string; indexador: Indexador; semestral: RegExp | null }[] = [
  { padrao: /renda ?\+|renda mais|aposentadoria extra/, tipo: "Tesouro Renda+ Aposentadoria Extra", indexador: "IPCA", semestral: null },
  { padrao: /educa ?\+|educa mais/, tipo: "Tesouro Educa+", indexador: "IPCA", semestral: null },
  { padrao: /\bigp ?-?m\b/, tipo: "Tesouro IGPM+ com Juros Semestrais", indexador: "IGPM", semestral: null },
  { padrao: /\bipca\b|\bntn ?-?b\b/, tipo: "Tesouro IPCA+", indexador: "IPCA", semestral: /juros|semestra|\bntn ?-?b\b(?! principal)/ },
  { padrao: /prefixado|\bpre\b|\bltn\b|\bntn ?-?f\b/, tipo: "Tesouro Prefixado", indexador: "PRE", semestral: /juros|semestra|\bntn ?-?f\b/ },
  { padrao: /\bselic\b|\blft\b/, tipo: "Tesouro Selic", indexador: "SELIC", semestral: null },
];

/** Palavras que não ajudam a identificar o emissor ou o fundo. */
const PALAVRAS_GENERICAS = new Set([
  "banco", "bco", "do", "da", "de", "dos", "das", "e", "s", "a", "sa", "s/a", "ltda", "com", "sem", "o",
  "liquidez", "diaria", "vencimento", "venc", "vence", "em", "ate", "para", "no", "na", "ao", "ano", "anos",
  "aa", "cdi", "di", "ipca", "pre", "prefixado", "pos", "pos-fixado", "fixado", "selic", "taxa", "juros",
  "rendimento", "rende", "resgate", "imediato", "isento", "ir", "investimento", "aplicacao", "titulo",
  "meses", "mes", "dias", "dia", "d", "cdb", "lci", "lca", "lc", "lig", "rdb", "fundo", "fundos", "fii", "fic",
  "fif", "fi", "cri", "cra", "debenture", "debentures", "incentivada", "tesouro", "acao", "acoes",
  "imobiliario", "imobiliarios", "investimentos", "ticker", "empresa", "companhia",
]);

const ANO_ATUAL_MIN = 2000;

/** Interpreta o texto. `hoje` (ISO) define o que é prazo em anos e vencimento futuro. */
export function interpretar(texto: string, hoje: string): Interpretacao {
  // Erros de digitação nas palavras de tipo ("tesoro", "debentur") são corrigidos e avisados.
  const { texto: n, correcoes } = corrigirVocabulario(normalizar(texto));
  const removidos: RegExp[] = [];
  const registrar = (padrao: RegExp) => removidos.push(padrao);

  // Tipo de produto
  const tipo = TIPOS_PRODUTO.find((t) => t.padrao.test(n)) ?? null;
  const classe: Classe | null = tipo?.classe ?? null;

  // CNPJ (fundos): 14 dígitos com ou sem pontuação
  const cnpjMatch = n.match(/\b\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}\b/);
  const cnpj = cnpjMatch ? cnpjMatch[0].replace(/\D/g, "") : null;
  if (cnpjMatch) registrar(new RegExp(cnpjMatch[0].replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")));

  // Ticker: 4 caracteres começando por letra + 1 ou 2 dígitos (PETR4, HGLG11, B3SA3)
  let ticker: string | null = null;
  for (const token of n.split(/[\s,;]+/)) {
    if (/^[a-z][a-z0-9]{3}\d{1,2}$/.test(token) && !/^20\d{2}$/.test(token)) {
      ticker = token.toUpperCase();
      registrar(new RegExp(`\\b${token}\\b`));
      break;
    }
  }

  // Indexador e taxa
  let indexador: Indexador | null = null;
  let pctCdi: number | null = null;
  let spread: number | null = null;
  let taxaPre: number | null = null;

  const pctCdiMatch = n.match(/(\d{1,3}(?:[.,]\d+)?)\s*%\s*(?:do\s+)?(?:cdi|di)\b/);
  const cdiSpread = n.match(/\bcdi\s*\+\s*(\d{1,2}(?:[.,]\d+)?)\s*%?/);
  const ipcaSpread = n.match(/\bipca\s*\+\s*(\d{1,2}(?:[.,]\d+)?)\s*%/) ?? n.match(/\bipca\s*\+\s*(\d{1,2}[.,]\d+)/);
  const preTaxa = n.match(/(\d{1,2}(?:[.,]\d+)?)\s*%\s*(?:a\.?\s?a\.?|ao ano)(?!\w)/);

  if (pctCdiMatch) {
    indexador = "CDI";
    pctCdi = numeroBr(pctCdiMatch[1]);
    registrar(/(\d{1,3}(?:[.,]\d+)?)\s*%\s*(?:do\s+)?(?:cdi|di)\b/);
  } else if (cdiSpread) {
    indexador = "CDI";
    spread = numeroBr(cdiSpread[1]);
    registrar(/\bcdi\s*\+\s*(\d{1,2}(?:[.,]\d+)?)\s*%?/);
  } else if (ipcaSpread) {
    indexador = "IPCA";
    spread = numeroBr(ipcaSpread[1]);
    registrar(/\bipca\s*\+\s*(\d{1,2}(?:[.,]\d+)?)\s*%?/);
  } else if (/\bipca\b/.test(n)) {
    indexador = "IPCA";
  } else if (/\bselic\b/.test(n)) {
    indexador = "SELIC";
  } else if (/\bigp ?-?m\b/.test(n)) {
    indexador = "IGPM";
  } else if (preTaxa || /\bpre\b|prefixad/.test(n)) {
    indexador = "PRE";
    if (preTaxa) {
      taxaPre = numeroBr(preTaxa[1]);
      registrar(/(\d{1,2}(?:[.,]\d+)?)\s*%\s*(?:a\.?\s?a\.?|ao ano)/);
    }
  } else if (/\bpos\b|pos-?fixad/.test(n)) {
    indexador = "CDI";
  }

  // Título público: tipo e juros semestrais
  let tesouro: Interpretacao["tesouro"] = null;
  if (classe === "TITULO_PUBLICO") {
    const t = TIPOS_TESOURO.find((x) => x.padrao.test(n));
    if (t) {
      const jurosSemestrais = t.semestral ? t.semestral.test(n) : t.tipo.includes("Juros Semestrais");
      const tipoFinal = jurosSemestrais && !t.tipo.includes("Juros Semestrais") ? `${t.tipo} com Juros Semestrais` : t.tipo;
      tesouro = { tipo: tipoFinal, indexador: t.indexador, jurosSemestrais };
      indexador = t.indexador;
    }
  }

  // Liquidez
  let liquidezDias: number | null = null;
  const dMais = n.match(/\bd\s*\+\s*(\d{1,3})\b/);
  if (/liquidez diaria|liq\.? ?diaria|resgate (diario|imediato)|\bdiaria\b|\bliquidez imediata\b/.test(n)) {
    liquidezDias = 0;
  } else if (dMais) {
    liquidezDias = Number(dMais[1]);
  }

  // Vencimento: data completa, mês/ano, ano isolado ou prazo em anos/meses/dias
  const base = new Date(`${hoje}T00:00:00Z`);
  let vencimento: string | null = null;
  let vencimentoAproximado = false;
  let anoInformado: number | null = null;
  const dataCompleta = n.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/);
  const mesAno = n.match(/\b(\d{2})\/(\d{4})\b/);
  const ano = n.match(/\b(20\d{2})\b/);
  const prazo = n.match(/\b(\d{1,2})\s*(anos?|meses|mes|dias)\b/);
  if (dataCompleta) {
    vencimento = `${dataCompleta[3]}-${dataCompleta[2]}-${dataCompleta[1]}`;
    anoInformado = Number(dataCompleta[3]);
  } else if (mesAno) {
    const ultimoDia = new Date(Date.UTC(Number(mesAno[2]), Number(mesAno[1]), 0));
    vencimento = ultimoDia.toISOString().slice(0, 10);
    anoInformado = Number(mesAno[2]);
  } else if (ano && Number(ano[1]) >= ANO_ATUAL_MIN) {
    // Só o ano: usa o meio do ano como aproximação (o Tesouro troca pela data real na busca).
    anoInformado = Number(ano[1]);
    vencimento = `${anoInformado}-06-30`;
    vencimentoAproximado = true;
  } else if (prazo) {
    const quantidade = Number(prazo[1]);
    const d = new Date(base);
    if (prazo[2].startsWith("ano")) d.setUTCFullYear(d.getUTCFullYear() + quantidade);
    else if (prazo[2].startsWith("mes")) d.setUTCMonth(d.getUTCMonth() + quantidade);
    else d.setUTCDate(d.getUTCDate() + quantidade);
    vencimento = d.toISOString().slice(0, 10);
  }

  // Um ticker sem tipo explícito fica com classe nula: a busca no banco decide se é FII ou ação.

  // Nomes candidatos: o que sobra depois de tirar números, taxas, datas e palavras genéricas
  let resto = n;
  for (const padrao of removidos) resto = resto.replace(padrao, " ");
  if (tipo) resto = resto.replace(tipo.padrao, " ");
  resto = resto
    .replace(/\b\d{2}\/\d{2}\/\d{4}\b|\b\d{2}\/\d{4}\b|\b20\d{2}\b/g, " ")
    .replace(/\bd\s*\+\s*\d+\b/g, " ")
    .replace(/\d+([.,]\d+)?\s*%?/g, " ")
    .replace(/[%+()\-–:]/g, " ");
  const todas = resto.split(/\s+/).filter(Boolean);
  const palavras = todas.filter((p) => !PALAVRAS_GENERICAS.has(p.replace(/\./g, "")));
  const nomesCandidatos: string[] = [];
  if (palavras.length) {
    nomesCandidatos.push(palavras.join(" "));
    if (palavras.length > 1) nomesCandidatos.push(palavras[0]);
  }
  // O texto inteiro do nome (com "banco", "do"...) também é candidato: casa apelidos como "banco do brasil".
  const nomeCompleto = todas
    .filter((p) => !/^(liquidez|diaria|vencimento|venc|vence|ate|em|para|anos?|meses|dias|isento|ir)$/.test(p))
    .join(" ")
    .replace(/[^a-z0-9 ]/g, "")
    .trim();
  if (nomeCompleto && !nomesCandidatos.includes(nomeCompleto)) nomesCandidatos.push(nomeCompleto);

  return {
    textoOriginal: texto,
    textoNormalizado: n,
    classe,
    produto: tipo?.produto ?? (ticker ? "LISTADO" : null),
    indexador,
    pctCdi,
    spread,
    taxaPre,
    liquidezDias,
    vencimento,
    vencimentoAproximado,
    anoInformado,
    isentoIr: Boolean(tipo?.isento),
    rendeFacil: Boolean(tipo?.rendeFacil),
    ticker,
    cnpj,
    tesouro,
    nomesCandidatos,
    correcoes,
  };
}
