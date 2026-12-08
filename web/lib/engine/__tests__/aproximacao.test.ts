import { describe, expect, it } from "vitest";

import { corrigirVocabulario, distancia } from "../aproximacao";
import { interpretar } from "../parser";

const HOJE = "2026-12-08";

describe("distância de edição", () => {
  it("conta inserção, remoção, troca e inversão de vizinhas como um erro", () => {
    expect(distancia("tesoro", "tesouro")).toBe(1); // letra faltando
    expect(distancia("tesouuro", "tesouro")).toBe(1); // letra a mais
    expect(distancia("tezouro", "tesouro")).toBe(1); // letra trocada
    expect(distancia("debentrue", "debenture")).toBe(1); // vizinhas invertidas
    expect(distancia("cdb", "cdb")).toBe(0);
  });
});

describe("correção das palavras de tipo", () => {
  it.each([
    ["tesoro ipca+ 2045", "TITULO_PUBLICO"],
    ["tezouro selic 2029", "TITULO_PUBLICO"],
    ["debentur petrobras ipca + 6%", "CREDITO_PRIVADO"],
    ["fundo imobilirio kinea rendimentos", "FII"],
    ["poupnca caixa", "POUPANCA"],
    ["fundos multimecado", "FUNDO"],
  ])("“%s” é reconhecido como %s e a correção é registrada", (texto, classe) => {
    const i = interpretar(texto, HOJE);
    expect(i.classe).toBe(classe);
    expect(i.correcoes.length).toBeGreaterThan(0);
  });

  it("liquidez e vencimento com erro também são entendidos", () => {
    const i = interpretar("CDB Itaú 100% CDI liquidex diara", HOJE);
    expect(i.liquidezDias).toBe(0);
    expect(i.correcoes.map((c) => c.para)).toEqual(expect.arrayContaining(["liquidez", "diaria"]));
  });

  it("não mexe em palavras certas, curtas ou que são nomes", () => {
    expect(corrigirVocabulario("rende facil").correcoes).toEqual([]);
    expect(corrigirVocabulario("cbd itausa credit suisse").correcoes).toEqual([]);
    expect(corrigirVocabulario("vale petrobras weg").correcoes).toEqual([]);
    // "rendimento" fica a 2 letras de "vencimento": é nome de fundo, não pode virar prazo.
    expect(corrigirVocabulario("kinea rendimento").correcoes).toEqual([]);
    expect(corrigirVocabulario("xp credit referenciado").correcoes).toEqual([]);
  });

  it("palavras de ação viram classe ACAO e saem do nome procurado", () => {
    const i = interpretar("ações da Vale", HOJE);
    expect(i.classe).toBe("ACAO");
    expect(i.nomesCandidatos[0]).toBe("vale");
  });
});
