import { describe, expect, it } from "vitest";

import { interpretar } from "../parser";
import { HOJE } from "./apoio";

describe("parser de texto livre", () => {
  it("CDB com % do CDI, liquidez diária e emissor", () => {
    const i = interpretar("CDB Banco Inter 110% CDI liquidez diária", HOJE);
    expect(i.classe).toBe("RF_BANCARIA");
    expect(i.produto).toBe("CDB");
    expect(i.indexador).toBe("CDI");
    expect(i.pctCdi).toBe(110);
    expect(i.liquidezDias).toBe(0);
    expect(i.isentoIr).toBe(false);
    expect(i.nomesCandidatos[0]).toBe("inter");
  });

  it("o nome completo do emissor também é candidato (para apelidos com mais de uma palavra)", () => {
    const i = interpretar("LCA Banco do Brasil 92% CDI 2028", HOJE);
    expect(i.nomesCandidatos).toContain("banco do brasil");
    expect(i.nomesCandidatos[0]).toBe("brasil");
  });

  it("LCI isenta com prazo em anos", () => {
    const i = interpretar("LCI 90% do CDI 3 anos", HOJE);
    expect(i.isentoIr).toBe(true);
    expect(i.pctCdi).toBe(90);
    expect(i.vencimento).toBe("2029-12-06");
    expect(i.vencimentoAproximado).toBe(false);
  });

  it("CDB IPCA+ com spread decimal e ano de vencimento", () => {
    const i = interpretar("CDB IPCA + 6,5% 2030", HOJE);
    expect(i.indexador).toBe("IPCA");
    expect(i.spread).toBe(6.5);
    expect(i.anoInformado).toBe(2030);
    expect(i.vencimentoAproximado).toBe(true);
  });

  it("CDB prefixado com taxa ao ano e mês/ano", () => {
    const i = interpretar("CDB prefixado 13,2% a.a. venc 01/2029", HOJE);
    expect(i.indexador).toBe("PRE");
    expect(i.taxaPre).toBe(13.2);
    expect(i.vencimento).toBe("2029-01-31");
  });

  it("Tesouro IPCA+ sem juros semestrais", () => {
    const i = interpretar("Tesouro IPCA+ 2035", HOJE);
    expect(i.classe).toBe("TITULO_PUBLICO");
    expect(i.tesouro).toEqual({ tipo: "Tesouro IPCA+", indexador: "IPCA", jurosSemestrais: false });
    expect(i.anoInformado).toBe(2035);
    expect(i.spread).toBeNull();
  });

  it("NTN-B é Tesouro IPCA+ com juros semestrais", () => {
    const i = interpretar("NTN-B 2035", HOJE);
    expect(i.tesouro?.tipo).toBe("Tesouro IPCA+ com Juros Semestrais");
  });

  it("Tesouro Selic, Prefixado, Renda+ e Educa+", () => {
    expect(interpretar("tesouro selic 2029", HOJE).tesouro?.tipo).toBe("Tesouro Selic");
    expect(interpretar("Tesouro Prefixado 2027", HOJE).tesouro?.tipo).toBe("Tesouro Prefixado");
    expect(interpretar("Tesouro Renda+ 2030", HOJE).tesouro?.tipo).toBe("Tesouro Renda+ Aposentadoria Extra");
    expect(interpretar("tesouro educa+ 2035", HOJE).tesouro?.tipo).toBe("Tesouro Educa+");
  });

  it("ticker em maiúsculas ou minúsculas, sem classe definida pelo texto", () => {
    expect(interpretar("PETR4", HOJE).ticker).toBe("PETR4");
    const fii = interpretar("hglg11", HOJE);
    expect(fii.ticker).toBe("HGLG11");
    expect(fii.classe).toBeNull();
  });

  it("fundo por nome e por CNPJ", () => {
    const porNome = interpretar("fundo XP Crédito Privado", HOJE);
    expect(porNome.classe).toBe("FUNDO");
    expect(porNome.nomesCandidatos[0]).toBe("xp credito privado");
    expect(interpretar("fundo 12.345.678/0001-90", HOJE).cnpj).toBe("12345678000190");
  });

  it("poupança, rende fácil e COE", () => {
    expect(interpretar("Poupança da Caixa", HOJE).classe).toBe("POUPANCA");
    expect(interpretar("Rende Fácil do meu banco", HOJE).rendeFacil).toBe(true);
    expect(interpretar("COE do banco", HOJE).classe).toBe("COE");
  });

  it("texto sem tipo nem ticker", () => {
    const i = interpretar("quero investir em algo bom", HOJE);
    expect(i.classe).toBeNull();
    expect(i.ticker).toBeNull();
  });
});
