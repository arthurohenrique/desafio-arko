/**
 * Os quatro exemplos da seção 5 do enunciado. Os dados de entrada imitam o que a busca no
 * Databricks devolve (segmento do banco, dados do FII, vencimento do título).
 */

import { describe, expect, it } from "vitest";

import { acao, analisarTexto, decisivas, emissor, fii, titulo, violadas } from "./apoio";

describe("exemplos do enunciado", () => {
  it("CDB Banco Itaú 100% CDI liquidez diária → recomenda com condição, reserva", () => {
    const a = analisarTexto("CDB Banco Itaú 100% CDI liquidez diária", { emissor: emissor("S1", "ITAÚ UNIBANCO S.A.") });
    expect(a.veredito).toBe("RECOMENDA_COM_CONDICAO");
    expect(a.objetivo?.codigo).toBe("RESERVA");
    expect(decisivas(a)).toEqual(
      expect.arrayContaining(["4.3-fgc-banco-grande", "obj-reserva-cdb", "4.2-liquidez-diaria-so-reserva"]),
    );
  });

  it("CDB Banco Pequeno S.A. 130% CDI vencimento 2028 → não recomenda, FGC não é carta branca", () => {
    const a = analisarTexto("CDB Banco Pequeno S.A. 130% CDI vencimento 2028", { emissor: null });
    expect(a.veredito).toBe("NAO_RECOMENDA");
    expect(a.objetivo).toBeNull();
    expect(violadas(a)).toContain("4.3-fgc-banco-grande");
    expect(a.alternativas.join(" ")).toMatch(/banco grande/);
    expect(a.avisos.join(" ")).toMatch(/Não encontrei o emissor "pequeno"/);
  });

  it("HGLG11 → recomenda, aposentadoria, multi-multi-multi", () => {
    const a = analisarTexto("HGLG11", {
      fii: fii({ ticker: "HGLG11", nImoveis: 36, nUfs: 5, pctMaiorInquilino: 0.047, dy12m: 0.084 }),
    });
    expect(a.veredito).toBe("RECOMENDA");
    expect(a.objetivo?.codigo).toBe("APOSENTADORIA");
    const multi = a.regras.find((r) => r.id === "4.5-multi-multi-multi");
    expect(multi?.status).toBe("atende");
    expect(a.regras.find((r) => r.id === "4.5-renda-acima-de-valorizacao")?.mensagem).toMatch(/8,4%/);
  });

  it("Tesouro IPCA+ 2045 → não recomenda, vencimento de 2040 em diante", () => {
    const encontrado = analisarTexto("Tesouro IPCA+ 2045", { titulo: titulo({ dataVencimento: "2045-05-15" }) });
    expect(encontrado.veredito).toBe("NAO_RECOMENDA");
    expect(violadas(encontrado)).toContain("4.3-vencimento-2040");
    expect(encontrado.alternativas.join(" ")).toMatch(/antes de 2040/);

    // Mesmo sem o título na base, o ano digitado basta para a regra decidir.
    const naoEncontrado = analisarTexto("Tesouro IPCA+ 2045");
    expect(naoEncontrado.veredito).toBe("NAO_RECOMENDA");
    expect(naoEncontrado.avisos.join(" ")).toMatch(/Não encontrei esse título/);
  });
});

describe("4.1 renda variável nunca entra para objetivo de 1 a 5 anos", () => {
  it("ação com objetivo em 3 anos é vetada, com a alternativa de renda fixa", () => {
    const a = analisarTexto("PETR4 para um objetivo em 3 anos", { acao: acao() });
    expect(a.veredito).toBe("NAO_RECOMENDA");
    expect(violadas(a)).toContain("4.1-rv-fora-do-curto-prazo");
    expect(a.alternativas.join(" ")).toMatch(/renda fixa/i);
  });

  it("sem prazo informado, a regra não se aplica (o FII segue para a aposentadoria)", () => {
    const a = analisarTexto("HGLG11", { fii: fii() });
    expect(violadas(a)).not.toContain("4.1-rv-fora-do-curto-prazo");
  });

  it("prazo longo (10 anos) passa", () => {
    const a = analisarTexto("PETR4 para daqui a 10 anos", { acao: acao() });
    expect(violadas(a)).not.toContain("4.1-rv-fora-do-curto-prazo");
  });
});
