/**
 * Motor de regras: texto digitado + dados do Databricks + regras como dado → análise.
 *
 * Fluxo: `interpretar` (texto → interpretação) → a camada de busca (fora daqui) encontra os dados
 * → `analisar` (características → avaliação das regras → veredito).
 */

import { avaliar } from "./avaliador";
import { montarCaracteristicas } from "./caracteristicas";
import type { Analise, DadosResolvidos, Interpretacao, Objetivo, Parametros, Regra } from "./tipos";

export { interpretar, normalizar } from "./parser";
export { carregarObjetivos, carregarParametros, carregarRegras } from "./config";
export { aliquotaIr, equivalenteBruto } from "./caracteristicas";
export type * from "./tipos";

export interface EntradaAnalise {
  interpretacao: Interpretacao;
  dados: DadosResolvidos;
  regras: Regra[];
  parametros: Parametros;
  objetivos: Objetivo[];
  /** Data de referência (yyyy-mm-dd), para prazos e vencimentos. */
  hoje: string;
}

export function analisar({ interpretacao, dados, regras, parametros, objetivos, hoje }: EntradaAnalise): Analise {
  const { classe, caracteristicas, avisos } = montarCaracteristicas(interpretacao, dados, parametros, hoje);
  const resultado = avaliar(classe, caracteristicas, regras, parametros, objetivos);
  return { ...resultado, classe, caracteristicas, avisos };
}
