/**
 * Avalia as regras de `config.regras` sobre as características do ativo e decide o veredito.
 *
 * Para cada regra cuja lista `classes` contém a classe do ativo:
 *   1. `aplica_se` (JSON Logic) falso → a regra não se aplica e não aparece.
 *   2. Falta alguma característica de `requer` → `se_faltar_dado` decide: "reprova" (a regra é
 *      violada, por precaução) ou "ignora" (a regra não é avaliada e não aparece na resposta).
 *   3. Senão, `passa` (JSON Logic) decide se o ativo atende ou viola a regra.
 *
 * Veredito:
 *   - alguma regra `veta` violada → NAO_RECOMENDA;
 *   - nenhuma regra `objetivo` atendida → NAO_RECOMENDA (o ativo não serve a nenhum objetivo);
 *   - alguma regra `condiciona` violada → RECOMENDA_COM_CONDICAO;
 *   - senão → RECOMENDA.
 * O objetivo é o de menor `ordem` entre as regras `objetivo` atendidas (ordem de alocação, 4.1).
 */

import jsonLogic from "json-logic-js";

import { lerCaminho, parametrosComFormatacao, preencherMensagem } from "./formatacao";
import type { Classe, Objetivo, Parametros, Regra, ResultadoRegra, Veredito } from "./tipos";

function ausente(valor: unknown): boolean {
  return valor === null || valor === undefined || (typeof valor === "number" && Number.isNaN(valor));
}

function verdadeiro(condicao: unknown, dados: Record<string, unknown>): boolean {
  return Boolean(jsonLogic.apply(condicao as Parameters<typeof jsonLogic.apply>[0], dados));
}

export interface ResultadoAvaliacao {
  veredito: Veredito;
  objetivo: Objetivo | null;
  resumo: string;
  regras: ResultadoRegra[];
  alternativas: string[];
}

export function avaliar(
  classe: Classe | null,
  caracteristicas: Record<string, unknown>,
  regras: Regra[],
  parametros: Parametros,
  objetivos: Objetivo[],
): ResultadoAvaliacao {
  if (!classe) {
    return {
      veredito: "NAO_RECOMENDA",
      objetivo: null,
      resumo:
        "Não consegui identificar o ativo. A filosofia só recomenda o que consegue analisar: informe o tipo (CDB, LCI, Tesouro, fundo), o ticker ou o CNPJ.",
      regras: [],
      alternativas: [],
    };
  }

  const dados = { ...caracteristicas, param: parametrosComFormatacao(parametros) };
  const resultados: ResultadoRegra[] = [];
  const objetivosAtendidos: { regra: Regra; resultado: ResultadoRegra }[] = [];

  for (const regra of regras) {
    if (!regra.classes.includes(classe)) continue;

    // A falta de dado é checada antes de `aplica_se`: no JSON Logic, comparações com nulo
    // (ex.: null <= 0) dão verdadeiro e fariam a regra se aplicar por engano.
    const faltando = regra.requer.filter((caminho) => ausente(lerCaminho(dados, caminho)));
    const reprova = regra.seFaltarDado === "reprova" && (regra.efeito === "veta" || regra.efeito === "condiciona");
    if (faltando.length && !reprova) continue;
    if (!verdadeiro(regra.aplicaSe, dados)) continue;

    let resultado: ResultadoRegra;
    if (faltando.length) {
      resultado = {
        id: regra.id,
        nome: regra.nome,
        secao: regra.secao,
        efeito: regra.efeito,
        status: "viola",
        mensagem: "Não há dados na base para verificar esta regra; na dúvida, a filosofia reprova.",
        alternativa: regra.alternativa ? preencherMensagem(regra.alternativa, dados) : null,
        decisiva: true,
      };
    } else {
      const atende = verdadeiro(regra.passa, dados);
      if (regra.efeito === "objetivo" && !atende) continue;
      resultado = {
        id: regra.id,
        nome: regra.nome,
        secao: regra.secao,
        efeito: regra.efeito,
        status: atende ? "atende" : "viola",
        mensagem: preencherMensagem(atende ? regra.mensagemOk : regra.mensagemFalha, dados),
        alternativa: !atende && regra.alternativa ? preencherMensagem(regra.alternativa, dados) : null,
        decisiva: regra.efeito === "veta" || (regra.efeito === "condiciona" && !atende),
      };
      if (regra.efeito === "objetivo") objetivosAtendidos.push({ regra, resultado });
    }
    resultados.push(resultado);
  }

  // Objetivo: o primeiro na ordem de alocação entre os atendidos.
  const ordem = new Map(objetivos.map((o) => [o.codigo, o]));
  objetivosAtendidos.sort(
    (a, b) => (ordem.get(a.regra.objetivo ?? "")?.ordem ?? 99) - (ordem.get(b.regra.objetivo ?? "")?.ordem ?? 99),
  );
  const vetos = resultados.filter((r) => r.efeito === "veta" && r.status === "viola");
  const condicoes = resultados.filter((r) => r.efeito === "condiciona" && r.status === "viola");

  // Ativo vetado não serve a nenhum objetivo: as regras de objetivo ficam só como informação.
  const escolhido = vetos.length ? null : (objetivosAtendidos[0] ?? null);
  for (const { resultado } of objetivosAtendidos) resultado.decisiva = resultado === escolhido?.resultado;
  const objetivo = escolhido ? (ordem.get(escolhido.regra.objetivo ?? "") ?? null) : null;

  let veredito: Veredito;
  let resumo: string;
  if (vetos.length) {
    veredito = "NAO_RECOMENDA";
    resumo = `${vetos[0].nome} (${vetos[0].secao}): ${vetos[0].mensagem}`;
  } else if (!objetivo) {
    veredito = "NAO_RECOMENDA";
    resumo = "Nenhuma regra da filosofia encaixa este ativo num objetivo de investimento (reserva, objetivo com data, varal ou aposentadoria).";
  } else if (condicoes.length) {
    veredito = "RECOMENDA_COM_CONDICAO";
    resumo = `${escolhido!.resultado.mensagem} Condição: ${condicoes.map((c) => c.mensagem).join(" ")}`;
  } else {
    veredito = "RECOMENDA";
    resumo = escolhido!.resultado.mensagem;
  }

  // Ordem de exibição: o que decidiu primeiro, depois o que foi atendido, depois o informativo.
  const peso = (r: ResultadoRegra) =>
    r.status === "viola" && r.efeito === "veta" ? 0
    : r.status === "viola" && r.efeito === "condiciona" ? 1
    : r.efeito === "objetivo" ? (r.decisiva ? 2 : 5)
    : r.status === "atende" && r.efeito !== "informa" ? 3
    : r.efeito === "informa" ? 4
    : 6;
  resultados.sort((a, b) => peso(a) - peso(b));

  const alternativas = [...new Set([...vetos, ...condicoes].map((r) => r.alternativa).filter((a): a is string => Boolean(a)))];

  return { veredito, objetivo, resumo, regras: resultados, alternativas };
}
