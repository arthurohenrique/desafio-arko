/**
 * Garante a regra principal do desafio: nenhum `if` por ativo. O código do motor não pode citar
 * tickers, nomes de bancos, de fundos ou de empresas. Comentários ficam de fora da verificação
 * (eles usam exemplos do enunciado para explicar o formato da entrada).
 */

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const PASTA_MOTOR = path.resolve(__dirname, "..");

function codigoSemComentarios(arquivo: string): string {
  return readFileSync(arquivo, "utf-8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
}

const arquivos = readdirSync(PASTA_MOTOR)
  .filter((nome) => nome.endsWith(".ts"))
  .map((nome) => ({ nome, codigo: codigoSemComentarios(path.join(PASTA_MOTOR, nome)) }));

// Nomes que apareceram no enunciado ou na exploração dos dados, mais os maiores bancos e empresas.
const NOMES_PROIBIDOS = [
  "itau", "itaú", "bradesco", "santander", "caixa economica", "banco do brasil", "btg", "nubank", "inter",
  "xp", "c6", "safra", "petrobras", "vale", "weg", "ambev", "taesa", "kinea", "cshg", "patria", "vinci",
].map((nome) => ({ nome, padrao: new RegExp(`(^|[^a-z0-9])${nome}([^a-z0-9]|$)`) }));

describe("nenhum if por ativo", () => {
  it("o motor tem arquivos para verificar", () => {
    expect(arquivos.length).toBeGreaterThan(4);
  });

  it.each(arquivos)("$nome não cita ticker", ({ codigo }) => {
    expect(codigo.match(/\b[A-Z][A-Z0-9]{3}\d{1,2}\b/g) ?? []).toEqual([]);
  });

  it.each(arquivos)("$nome não cita banco, fundo ou empresa", ({ codigo }) => {
    const minusculo = codigo.toLowerCase();
    expect(NOMES_PROIBIDOS.filter(({ padrao }) => padrao.test(minusculo)).map(({ nome }) => nome)).toEqual([]);
  });

  it.each(arquivos)("$nome não decide veredito fora das regras", ({ nome, codigo }) => {
    // Só o avaliador atribui veredito; e só a partir do resultado das regras.
    const atribuicoes = codigo.match(/veredito\s*=\s*"(RECOMENDA|RECOMENDA_COM_CONDICAO|NAO_RECOMENDA)"/g) ?? [];
    if (nome !== "avaliador.ts") expect(atribuicoes).toEqual([]);
  });
});
