/**
 * Ativos que nunca apareceram no desenvolvimento: bancos, fundos, FIIs e empresas com nomes
 * inventados. O veredito tem de sair só das características, porque nenhum desses nomes existe.
 */

import { describe, expect, it } from "vitest";

import { acao, analisarTexto, decisivas, emissor, fii, fundo, titulo, violadas } from "./apoio";

/** Gerador pseudoaleatório determinístico, para os testes de propriedade serem reproduzíveis. */
function gerador(semente: number) {
  let estado = semente;
  return () => {
    estado = (estado * 1103515245 + 12345) % 2 ** 31;
    return estado / 2 ** 31;
  };
}

describe("renda fixa bancária", () => {
  it("CDB de liquidez diária de banco S2 desconhecido → reserva, com condição", () => {
    const a = analisarTexto("CDB Banco Qualquer Coisa 102% CDI liquidez diária", { emissor: emissor("S2") });
    expect(a.veredito).toBe("RECOMENDA_COM_CONDICAO");
    expect(a.objetivo?.codigo).toBe("RESERVA");
  });

  it("CDB de banco S4 → não recomenda (FGC não é carta branca)", () => {
    const a = analisarTexto("CDB Banco Regional 125% CDI 2 anos", { emissor: emissor("S4") });
    expect(a.veredito).toBe("NAO_RECOMENDA");
    expect(violadas(a)).toEqual(["4.3-fgc-banco-grande"]);
  });

  it("LCI 90% do CDI por 3 anos de banco S1 → varal, comparada pelo equivalente bruto (105,88%)", () => {
    const a = analisarTexto("LCI Banco Sintético 90% CDI 3 anos", { emissor: emissor("S1") });
    expect(a.caracteristicas.taxa).toMatchObject({ equivalente_bruto_pct_cdi: 105.88 });
    expect(a.veredito).toBe("RECOMENDA");
    expect(a.objetivo?.codigo).toBe("VARAL");
    expect(a.regras.find((r) => r.id === "4.3-isento-equivalente-bruto")?.mensagem).toMatch(/105,88% do CDI/);
  });

  it("LCA 85% do CDI por 1 ano (IR 17,5%) → objetivo com data; equivalente 103,03%", () => {
    const a = analisarTexto("LCA 85% CDI 1 ano banco sintetico", { emissor: emissor("S2") });
    expect(a.caracteristicas.taxa).toMatchObject({ equivalente_bruto_pct_cdi: 103.03 });
    expect(a.veredito).toBe("RECOMENDA");
    expect(a.objetivo?.codigo).toBe("OBJETIVO_DATA");
  });

  it("LCI 80% do CDI por 1 ano → equivalente abaixo de 100%: recomenda com condição", () => {
    const a = analisarTexto("LCI 80% CDI 1 ano", { emissor: emissor("S1") });
    expect(a.veredito).toBe("RECOMENDA_COM_CONDICAO");
    expect(decisivas(a)).toContain("4.3-piso-cdi-bancario");
  });

  it("CDB IPCA+ de banco grande → com condição: IPCA+ entra pelo Tesouro", () => {
    const a = analisarTexto("CDB IPCA + 6% 2030", { emissor: emissor("S1") });
    expect(a.veredito).toBe("RECOMENDA_COM_CONDICAO");
    expect(a.objetivo?.codigo).toBe("VARAL");
    expect(a.alternativas.join(" ")).toMatch(/Tesouro IPCA\+/);
  });

  it("CDB de banco grande com vencimento depois de 2040 → não recomenda", () => {
    const a = analisarTexto("CDB 110% CDI vencimento 2042", { emissor: emissor("S1") });
    expect(a.veredito).toBe("NAO_RECOMENDA");
    expect(violadas(a)).toContain("4.3-vencimento-2040");
  });

  it("poupança, rende fácil e COE → não recomenda", () => {
    expect(analisarTexto("poupança").veredito).toBe("NAO_RECOMENDA");
    expect(analisarTexto("Rende Fácil do banco", { emissor: emissor("S1") }).veredito).toBe("NAO_RECOMENDA");
    expect(analisarTexto("COE capital protegido").veredito).toBe("NAO_RECOMENDA");
  });

  it("propriedade: 60 CDBs de liquidez diária aleatórios seguem só o segmento do banco", () => {
    const aleatorio = gerador(42);
    for (let i = 0; i < 60; i++) {
      const segmento = ["S1", "S2", "S3", "S4", "S5"][Math.floor(aleatorio() * 5)];
      const pct = 100 + Math.floor(aleatorio() * 30);
      const nome = `Banco Inventado Numero ${i}`;
      const a = analisarTexto(`CDB ${nome} ${pct}% CDI liquidez diária`, { emissor: emissor(segmento, nome.toUpperCase()) });
      if (segmento === "S1" || segmento === "S2") {
        expect(a.objetivo?.codigo, `${nome} ${segmento}`).toBe("RESERVA");
        expect(a.veredito).toBe("RECOMENDA_COM_CONDICAO");
      } else {
        expect(a.veredito, `${nome} ${segmento}`).toBe("NAO_RECOMENDA");
      }
    }
  });
});

describe("títulos públicos", () => {
  it("Tesouro Selic → com condição (pós-fixado preferencialmente por CDB), varal", () => {
    const a = analisarTexto("Tesouro Selic 2029", {
      titulo: titulo({ tipoTitulo: "Tesouro Selic", indexador: "SELIC", dataVencimento: "2029-03-01" }),
    });
    expect(a.veredito).toBe("RECOMENDA_COM_CONDICAO");
    expect(a.objetivo?.codigo).toBe("VARAL");
  });

  it("Tesouro Prefixado vencendo em menos de 2 anos → objetivo com data", () => {
    const a = analisarTexto("Tesouro Prefixado 2027", {
      titulo: titulo({ tipoTitulo: "Tesouro Prefixado", indexador: "PRE", dataVencimento: "2027-01-01" }),
    });
    expect(a.veredito).toBe("RECOMENDA");
    expect(a.objetivo?.codigo).toBe("OBJETIVO_DATA");
  });

  it("Tesouro IPCA+ 2035 → varal", () => {
    const a = analisarTexto("Tesouro IPCA+ 2035", { titulo: titulo({ dataVencimento: "2035-05-15" }) });
    expect(a.veredito).toBe("RECOMENDA");
    expect(a.objetivo?.codigo).toBe("VARAL");
  });

  it("Renda+ 2030 vence em 2049 → a regra usa o vencimento real, não o ano do nome", () => {
    const a = analisarTexto("Tesouro Renda+ 2030", {
      titulo: titulo({
        tipoTitulo: "Tesouro Renda+ Aposentadoria Extra",
        categoria: "RENDA_MAIS",
        nomeExibicao: "Tesouro Renda+ Aposentadoria Extra 2030",
        dataVencimento: "2049-12-15",
      }),
    });
    expect(a.veredito).toBe("NAO_RECOMENDA");
    expect(violadas(a)).toContain("4.3-vencimento-2040");
  });
});

describe("crédito privado", () => {
  it("debênture de empresa gigante → varal", () => {
    const a = analisarTexto("Debênture Empresa Sintética IPCA + 7% 2031", {
      empresaEmissora: { nome: "EMPRESA SINTETICA", valorMercado: 300e9 },
    });
    expect(a.veredito).toBe("RECOMENDA");
    expect(a.objetivo?.codigo).toBe("VARAL");
  });

  it("debênture de empresa média ou não encontrada → não recomenda", () => {
    const media = analisarTexto("Debênture Empresa Media IPCA + 9% 2030", {
      empresaEmissora: { nome: "EMPRESA MEDIA", valorMercado: 5e9 },
    });
    expect(media.veredito).toBe("NAO_RECOMENDA");
    expect(analisarTexto("CRA Fazenda Inventada 2029").veredito).toBe("NAO_RECOMENDA");
  });
});

describe("fundos", () => {
  it("fundo DI D+0 de administrador grande, histórico longo, acima do CDI → reserva", () => {
    const a = analisarTexto("fundo DI sintético", { fundo: fundo() });
    expect(a.veredito).toBe("RECOMENDA");
    expect(a.objetivo?.codigo).toBe("RESERVA");
  });

  it("fundo de renda fixa com 100% do CDI ou menos → não recomenda", () => {
    const a = analisarTexto("fundo renda fixa sintético", { fundo: fundo({ pctCdiPorJanela: { 12: 99, 24: 98 } }) });
    expect(a.veredito).toBe("NAO_RECOMENDA");
    expect(violadas(a)).toContain("4.4-rf-acima-do-cdi");
  });

  it("fundo de renda fixa sem rentabilidade conhecida → não recomenda (na dúvida, reprova)", () => {
    const a = analisarTexto("fundo novo", { fundo: fundo({ pctCdiPorJanela: {} }) });
    expect(a.veredito).toBe("NAO_RECOMENDA");
  });

  it("multimercado, fundo de fundos e FIP → não recomenda", () => {
    expect(analisarTexto("fundo x", { fundo: fundo({ classificacao: "Multimercado" }) }).veredito).toBe("NAO_RECOMENDA");
    expect(analisarTexto("fundo y", { fundo: fundo({ fundoDeFundos: true }) }).veredito).toBe("NAO_RECOMENDA");
    expect(
      analisarTexto("fundo z", { fundo: fundo({ tipoFundo: "FIP", classificacao: null }) }).veredito,
    ).toBe("NAO_RECOMENDA");
  });

  it("fundo com histórico curto → não recomenda", () => {
    const a = analisarTexto("fundo jovem", { fundo: fundo({ anosHistorico: 2.5 }) });
    expect(violadas(a)).toContain("4.4-historico-longo");
  });

  it("escada de liquidez: D+3 → objetivo com data; D+30 → prazos de 2 anos ou mais (com condição)", () => {
    const curto = analisarTexto("fundo rf d+3", { fundo: fundo({ diasResgate: 3 }) });
    expect(curto.objetivo?.codigo).toBe("OBJETIVO_DATA");
    expect(curto.veredito).toBe("RECOMENDA_COM_CONDICAO");

    const longo = analisarTexto("fundo rf d+30", { fundo: fundo({ diasResgate: 30 }) });
    expect(longo.objetivo?.codigo).toBe("VARAL");
    expect(decisivas(longo)).toContain("4.4-prefere-direto");
  });

  it("fundo D+0 de administrador que não é grande → não é reserva, mas serve a objetivo com data", () => {
    const a = analisarTexto("fundo di sintético", { fundo: fundo({ administradorSegmento: "S4" }) });
    expect(a.objetivo?.codigo).toBe("OBJETIVO_DATA");
    expect(a.veredito).toBe("RECOMENDA");
  });

  it("FIDC → aceito: dá acesso ao que pessoa física não compra direto", () => {
    const a = analisarTexto("fidc sintético", {
      fundo: fundo({ tipoFundo: "FIDC", classificacao: null, diasResgate: 60, pctCdiPorJanela: { 12: 120 } }),
    });
    expect(a.veredito).toBe("RECOMENDA");
    expect(a.objetivo?.codigo).toBe("VARAL");
  });

  it("fundo de ações → nenhum objetivo: não recomenda", () => {
    const a = analisarTexto("fundo de ações", { fundo: fundo({ classificacao: "Ações", diasResgate: 3 }) });
    expect(a.veredito).toBe("NAO_RECOMENDA");
    expect(a.objetivo).toBeNull();
  });
});

describe("fundos imobiliários", () => {
  it("FII de tijolo multi-multi-multi desconhecido → recomenda", () => {
    const a = analisarTexto("ZZZZ11", { fii: fii() });
    expect(a.veredito).toBe("RECOMENDA");
    expect(a.objetivo?.codigo).toBe("APOSENTADORIA");
  });

  it("FII de desenvolvimento ou fundo de fundos → não recomenda", () => {
    expect(
      analisarTexto("ZZZY11", { fii: fii({ tipo: "DESENVOLVIMENTO", tipoDescricao: "desenvolvimento" }) }).veredito,
    ).toBe("NAO_RECOMENDA");
    const fof = analisarTexto("ZZZX11", { fii: fii({ tipo: "FOF", tipoDescricao: "fundo de fundos" }) });
    expect(fof.veredito).toBe("NAO_RECOMENDA");
    expect(violadas(fof)).toEqual(expect.arrayContaining(["4.4-sem-fundo-de-fundos", "4.5-tipo-permitido"]));
  });

  it("FII com poucos imóveis ou numa região só → não recomenda (multi-multi-multi)", () => {
    const a = analisarTexto("ZZZW11", { fii: fii({ nImoveis: 2, nUfs: 1 }) });
    expect(violadas(a)).toContain("4.5-multi-multi-multi");
  });

  it("FII com inquilino dominante → não recomenda (inquilino único)", () => {
    const a = analisarTexto("ZZZV11", { fii: fii({ pctMaiorInquilino: 0.9 }) });
    expect(violadas(a)).toEqual(expect.arrayContaining(["4.5-inquilino-unico", "4.5-multi-multi-multi"]));
  });

  it("FII de tijolo que não informa inquilinos (shopping) → avaliado por imóveis e regiões", () => {
    const a = analisarTexto("ZZZU11", { fii: fii({ pctMaiorInquilino: null }) });
    expect(a.veredito).toBe("RECOMENDA");
  });

  it("FII de papel → com condição (carteira com pelo menos 50% em tijolo)", () => {
    const a = analisarTexto("ZZZT11", { fii: fii({ tipo: "PAPEL", tipoDescricao: "papel", nImoveis: 0, nUfs: 0 }) });
    expect(a.veredito).toBe("RECOMENDA_COM_CONDICAO");
    expect(decisivas(a)).toContain("4.5-minimo-tijolo");
  });
});

describe("ações", () => {
  it("empresa lucrativa, Novo Mercado, P/L baixo → recomenda, aposentadoria", () => {
    const a = analisarTexto("ZZZZ3", { acao: acao() });
    expect(a.veredito).toBe("RECOMENDA");
    expect(a.objetivo?.codigo).toBe("APOSENTADORIA");
  });

  it("ROE baixo ou prejuízo → não recomenda (preço bom não conserta ativo ruim)", () => {
    expect(analisarTexto("ZZZY3", { acao: acao({ roe: 0.05, pL: 4 }) }).veredito).toBe("NAO_RECOMENDA");
    expect(analisarTexto("ZZZX3", { acao: acao({ lucroPositivo: false }) }).veredito).toBe("NAO_RECOMENDA");
  });

  it("governança sem segmento especial ou preço alto → com condição", () => {
    const gestao = analisarTexto("ZZZW4", { acao: acao({ segmentoListagem: "Nível 1 de Governança Corporativa" }) });
    expect(gestao.veredito).toBe("RECOMENDA_COM_CONDICAO");
    expect(decisivas(gestao)).toContain("4.6-qualidade-da-gestao");

    const caro = analisarTexto("ZZZV3", { acao: acao({ pL: 30 }) });
    expect(caro.veredito).toBe("RECOMENDA_COM_CONDICAO");
    expect(decisivas(caro)).toContain("4.6-preco-pago");
  });
});

describe("respostas honestas", () => {
  it("texto sem tipo nem ticker → não identifica, sem erro", () => {
    const a = analisarTexto("algo que rende muito");
    expect(a.veredito).toBe("NAO_RECOMENDA");
    expect(a.classe).toBeNull();
    expect(a.avisos.join(" ")).toMatch(/Não consegui identificar/);
  });

  it("ticker que não está na base → avisa que não encontrou", () => {
    const a = analisarTexto("QWER3");
    expect(a.classe).toBeNull();
    expect(a.avisos.join(" ")).toMatch(/Não encontrei dados de QWER3/);
  });

  it("fundo não encontrado → avisa e não recomenda", () => {
    const a = analisarTexto("fundo Inexistente Total");
    expect(a.classe).toBe("FUNDO");
    expect(a.avisos.join(" ")).toMatch(/Não encontrei o fundo/);
    expect(a.veredito).toBe("NAO_RECOMENDA");
  });
});
