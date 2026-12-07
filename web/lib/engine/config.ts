/**
 * Converte as linhas de `config.regras`, `config.parametros` e `config.objetivos` (Databricks)
 * nos tipos do motor. Aceita as condições como texto JSON (como vêm da tabela) ou já como
 * objeto (como estão no seed `etl/seeds/regras.json`).
 */

import type { Classe, Efeito, Objetivo, Parametros, Regra } from "./tipos";

const EFEITOS: Efeito[] = ["veta", "condiciona", "informa", "objetivo"];

export interface LinhaRegra {
  id: string;
  nome: string;
  secao: string;
  classes: string[] | string;
  efeito: string;
  objetivo?: string | null;
  prioridade: number | string;
  aplica_se: unknown;
  requer: string[] | string;
  se_faltar_dado: string;
  passa: unknown;
  mensagem_ok?: string | null;
  mensagem_falha?: string | null;
  alternativa?: string | null;
}

function json<T>(valor: unknown): T {
  return (typeof valor === "string" ? JSON.parse(valor) : valor) as T;
}

export function carregarRegras(linhas: LinhaRegra[]): Regra[] {
  return linhas
    .map((linha) => {
      if (!EFEITOS.includes(linha.efeito as Efeito)) {
        throw new Error(`Regra ${linha.id}: efeito inválido "${linha.efeito}"`);
      }
      return {
        id: linha.id,
        nome: linha.nome,
        secao: linha.secao,
        classes: json<Classe[]>(linha.classes),
        efeito: linha.efeito as Efeito,
        objetivo: linha.objetivo ?? null,
        prioridade: Number(linha.prioridade),
        aplicaSe: json(linha.aplica_se),
        requer: json<string[]>(linha.requer),
        seFaltarDado: linha.se_faltar_dado === "reprova" ? "reprova" : "ignora",
        passa: json(linha.passa),
        mensagemOk: linha.mensagem_ok ?? "",
        mensagemFalha: linha.mensagem_falha ?? "",
        alternativa: linha.alternativa ?? "",
      } satisfies Regra;
    })
    .sort((a, b) => a.prioridade - b.prioridade || a.id.localeCompare(b.id));
}

export function carregarParametros(linhas: { chave: string; valor: string }[]): Parametros {
  const parametros: Parametros = {};
  for (const { chave, valor } of linhas) {
    parametros[chave] = JSON.parse(valor);
  }
  return parametros;
}

export function carregarObjetivos(
  linhas: { codigo: string; ordem: number | string; nome: string; descricao: string }[],
): Objetivo[] {
  return linhas
    .map((l) => ({ codigo: l.codigo, ordem: Number(l.ordem), nome: l.nome, descricao: l.descricao }))
    .sort((a, b) => a.ordem - b.ordem);
}

/** Lê um parâmetro numérico; erro claro se ele não existir (a regra depende dele). */
export function numeroParametro(parametros: Parametros, chave: string): number {
  const valor = parametros[chave];
  if (typeof valor !== "number") {
    throw new Error(`Parâmetro numérico ausente ou inválido: ${chave}`);
  }
  return valor;
}
