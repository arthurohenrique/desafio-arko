/**
 * Tipos do motor de regras.
 *
 * O motor é puro: não lê banco nem rede. Recebe o texto digitado, os dados já buscados no
 * Databricks (`DadosResolvidos`), as regras e os parâmetros (`config.regras` e
 * `config.parametros`) e devolve a análise.
 */

import type { RulesLogic } from "json-logic-js";

/** Classes de ativo usadas pelas regras (campo `classes` de `config.regras`). */
export type Classe =
  | "RF_BANCARIA"
  | "TITULO_PUBLICO"
  | "CREDITO_PRIVADO"
  | "FUNDO"
  | "FII"
  | "ACAO"
  | "POUPANCA"
  | "COE";

export type Indexador = "CDI" | "IPCA" | "PRE" | "SELIC" | "IGPM";

export type Efeito = "veta" | "condiciona" | "informa" | "objetivo";

export type Veredito = "RECOMENDA" | "RECOMENDA_COM_CONDICAO" | "NAO_RECOMENDA";

/** Uma regra como está em `config.regras`, com as condições já convertidas de JSON. */
export interface Regra {
  id: string;
  nome: string;
  secao: string;
  classes: Classe[];
  efeito: Efeito;
  objetivo: string | null;
  prioridade: number;
  aplicaSe: RulesLogic;
  requer: string[];
  seFaltarDado: "reprova" | "ignora";
  passa: RulesLogic;
  mensagemOk: string;
  mensagemFalha: string;
  alternativa: string;
}

export interface Objetivo {
  codigo: string;
  ordem: number;
  nome: string;
  descricao: string;
}

/** Parâmetros de `config.parametros`, já convertidos de JSON (números, listas, objetos). */
export type Parametros = Record<string, unknown>;

/** O que o parser entendeu do texto digitado. Nenhum campo vem do banco. */
export interface Interpretacao {
  textoOriginal: string;
  textoNormalizado: string;
  /** Classe identificada pelo texto; nula quando só há ticker ou nome (a busca no banco decide). */
  classe: Classe | null;
  produto: string | null;
  indexador: Indexador | null;
  /** Percentual do CDI (ex.: 110 para "110% do CDI"). */
  pctCdi: number | null;
  /** Spread sobre o indexador, em % ao ano (ex.: 6 para "IPCA + 6%"). */
  spread: number | null;
  /** Taxa prefixada em % ao ano. */
  taxaPre: number | null;
  liquidezDias: number | null;
  /** Data de vencimento (ISO yyyy-mm-dd) e se ela é aproximada (só o ano foi informado). */
  vencimento: string | null;
  vencimentoAproximado: boolean;
  anoInformado: number | null;
  isentoIr: boolean;
  rendeFacil: boolean;
  ticker: string | null;
  cnpj: string | null;
  /** Detalhes do título público digitado (tipo e se tem juros semestrais). */
  tesouro: { tipo: string; indexador: Indexador; jurosSemestrais: boolean } | null;
  /** Textos candidatos a nome do emissor ou do fundo, do mais específico ao mais genérico. */
  nomesCandidatos: string[];
  /** Palavras de tipo corrigidas (erro de digitação), para a resposta avisar. */
  correcoes: { de: string; para: string }[];
}

/** Dados do Databricks que a camada de busca encontrou para o ativo (colunas do gold). */
export interface DadosResolvidos {
  emissor?: { cnpjBase: string; nome: string; segmentoPrudencial: string | null } | null;
  empresaEmissora?: { nome: string; valorMercado: number | null } | null;
  titulo?: {
    idTitulo: string;
    nomeExibicao: string;
    tipoTitulo: string;
    indexador: Indexador;
    jurosSemestrais: boolean;
    categoria: string;
    dataVencimento: string;
    emNegociacao: boolean;
    taxaCompra: number | null;
    puBase: number | null;
    dataPreco: string | null;
  } | null;
  fundo?: {
    cnpj: string;
    nome: string;
    tipoFundo: string;
    classificacao: string | null;
    classificacaoAnbima: string | null;
    referenciadoDi: boolean;
    fundoDeFundos: boolean | null;
    diasResgate: number | null;
    anosHistorico: number | null;
    patrimonioLiquido: number | null;
    cotistas: number | null;
    administradorNome: string | null;
    administradorSegmento: string | null;
    taxaAdministracao: number | null;
    /** % do CDI por janela em meses (12, 24, 36), quando houver histórico. */
    pctCdiPorJanela: Record<number, number>;
  } | null;
  fii?: {
    ticker: string;
    nome: string;
    tipo: string;
    tipoDescricao: string;
    segmento: string | null;
    nImoveis: number;
    nUfs: number;
    ufs: string[];
    pctMaiorInquilino: number | null;
    vacanciaMedia: number | null;
    cotistas: number | null;
    patrimonioLiquido: number | null;
    dy12m: number | null;
    preco: number | null;
  } | null;
  acao?: {
    ticker: string;
    empresa: string;
    especie: string;
    setor: string | null;
    segmentoListagem: string | null;
    lucroPositivo: boolean | null;
    roe: number | null;
    pL: number | null;
    valorMercado: number | null;
    dy12m: number | null;
    preco: number | null;
  } | null;
}

/** Resultado de uma regra para o ativo. */
export type StatusRegra = "atende" | "viola" | "nao_avaliada";

export interface ResultadoRegra {
  id: string;
  nome: string;
  secao: string;
  efeito: Efeito;
  status: StatusRegra;
  /** Explica o resultado, já com os valores do ativo. */
  mensagem: string;
  alternativa: string | null;
  /** A regra pesou no veredito (veto, condição ou objetivo). */
  decisiva: boolean;
}

export interface Analise {
  veredito: Veredito;
  objetivo: Objetivo | null;
  classe: Classe | null;
  /** Frase curta com o motivo principal do veredito. */
  resumo: string;
  regras: ResultadoRegra[];
  alternativas: string[];
  /** Características usadas na avaliação (as variáveis das regras). */
  caracteristicas: Record<string, unknown>;
  /** Avisos para a resposta honesta (ex.: ativo não encontrado na base). */
  avisos: string[];
}
