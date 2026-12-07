/**
 * Apoio aos testes: carrega as regras, os parâmetros e os objetivos dos MESMOS seeds que o ETL envia
 * ao Databricks (etl/seeds). Assim os testes avaliam exatamente as regras que a aplicação usa.
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import { analisar, carregarObjetivos, carregarParametros, carregarRegras, interpretar } from "../index";
import type { LinhaRegra } from "../config";
import type { Analise, DadosResolvidos } from "../tipos";

const SEEDS = path.resolve(__dirname, "../../../../etl/seeds");

/** CSV simples com aspas duplas ("" dentro de campo entre aspas). */
export function lerCsv(texto: string): Record<string, string>[] {
  const linhas: string[][] = [];
  let campo = "";
  let linha: string[] = [];
  let entreAspas = false;
  for (let i = 0; i < texto.length; i++) {
    const ch = texto[i];
    if (entreAspas) {
      if (ch === '"' && texto[i + 1] === '"') {
        campo += '"';
        i++;
      } else if (ch === '"') entreAspas = false;
      else campo += ch;
    } else if (ch === '"') entreAspas = true;
    else if (ch === ",") {
      linha.push(campo);
      campo = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && texto[i + 1] === "\n") i++;
      linha.push(campo);
      if (linha.some((c) => c !== "")) linhas.push(linha);
      linha = [];
      campo = "";
    } else campo += ch;
  }
  if (campo || linha.length) {
    linha.push(campo);
    linhas.push(linha);
  }
  const [cabecalho, ...resto] = linhas;
  return resto.map((l) => Object.fromEntries(cabecalho.map((c, i) => [c, l[i] ?? ""])));
}

const ler = (nome: string) => readFileSync(path.join(SEEDS, nome), "utf-8");

export const REGRAS = carregarRegras(JSON.parse(ler("regras.json")) as LinhaRegra[]);
export const PARAMETROS = carregarParametros(lerCsv(ler("parametros.csv")) as { chave: string; valor: string }[]);
export const OBJETIVOS = carregarObjetivos(
  lerCsv(ler("objetivos.csv")) as { codigo: string; ordem: string; nome: string; descricao: string }[],
);
export const HOJE = "2026-12-06";

export function analisarTexto(texto: string, dados: DadosResolvidos = {}): Analise {
  return analisar({
    interpretacao: interpretar(texto, HOJE),
    dados,
    regras: REGRAS,
    parametros: PARAMETROS,
    objetivos: OBJETIVOS,
    hoje: HOJE,
  });
}

/** Ids das regras que decidiram o veredito. */
export function decisivas(analise: Analise): string[] {
  return analise.regras.filter((r) => r.decisiva).map((r) => r.id);
}

export function violadas(analise: Analise): string[] {
  return analise.regras.filter((r) => r.status === "viola").map((r) => r.id);
}

// ---------------------------------------------------------------------------
// Fábricas de dados sintéticos: nomes inventados, nenhum ativo real.
// ---------------------------------------------------------------------------

let contador = 0;
const sufixo = () => `${++contador}`.padStart(3, "0");

export function emissor(segmento: string | null, nome = `BANCO SINTETICO ${sufixo()} S.A.`): DadosResolvidos["emissor"] {
  return { cnpjBase: `9${sufixo()}0000`, nome, segmentoPrudencial: segmento };
}

export function fundo(campos: Partial<NonNullable<DadosResolvidos["fundo"]>> = {}): DadosResolvidos["fundo"] {
  return {
    cnpj: `99${sufixo()}000000000`.slice(0, 14),
    nome: `FUNDO SINTETICO ${sufixo()} FIF RENDA FIXA`,
    tipoFundo: "FIF",
    classificacao: "Renda Fixa",
    classificacaoAnbima: null,
    referenciadoDi: true,
    fundoDeFundos: false,
    diasResgate: 0,
    anosHistorico: 12,
    patrimonioLiquido: 5e9,
    cotistas: 10000,
    administradorNome: "ADMINISTRADORA SINTETICA",
    administradorSegmento: "S1",
    taxaAdministracao: 0.2,
    pctCdiPorJanela: { 12: 103, 24: 102, 36: 101.5 },
    ...campos,
  };
}

export function fii(campos: Partial<NonNullable<DadosResolvidos["fii"]>> = {}): DadosResolvidos["fii"] {
  return {
    ticker: `ZZ${sufixo().slice(1)}11`.slice(0, 6),
    nome: `FII SINTETICO ${sufixo()}`,
    tipo: "TIJOLO",
    tipoDescricao: "tijolo (imóveis para renda)",
    segmento: "Logística",
    nImoveis: 20,
    nUfs: 6,
    ufs: ["SP", "MG", "RJ", "PR", "SC", "PE"],
    pctMaiorInquilino: 0.06,
    vacanciaMedia: 0.03,
    cotistas: 200000,
    patrimonioLiquido: 3e9,
    dy12m: 0.095,
    preco: 100,
    ...campos,
  };
}

export function acao(campos: Partial<NonNullable<DadosResolvidos["acao"]>> = {}): DadosResolvidos["acao"] {
  return {
    ticker: `ZZZ${sufixo().slice(2)}3`.slice(0, 5),
    empresa: `EMPRESA SINTETICA ${sufixo()}`,
    especie: "ON",
    setor: "Energia Elétrica",
    segmentoListagem: "Novo Mercado",
    lucroPositivo: true,
    roe: 0.2,
    pL: 8,
    valorMercado: 80e9,
    dy12m: 0.07,
    preco: 30,
    ...campos,
  };
}

export function titulo(campos: Partial<NonNullable<DadosResolvidos["titulo"]>>): DadosResolvidos["titulo"] {
  return {
    idTitulo: "TITULO_SINTETICO",
    nomeExibicao: "Tesouro Sintético",
    tipoTitulo: "Tesouro IPCA+",
    indexador: "IPCA",
    jurosSemestrais: false,
    categoria: "TRADICIONAL",
    dataVencimento: "2035-05-15",
    emNegociacao: true,
    taxaCompra: 7.1,
    puBase: 1800,
    dataPreco: "2026-12-04",
    ...campos,
  };
}
