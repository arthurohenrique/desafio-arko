import { existsSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { logoDoAtivo, logoDoTicker, logoPorNome } from "./index";
import marcas from "./marcas.json";
import tickers from "./tickers.json";

const publico = path.resolve(__dirname, "../../public");

describe("logos", () => {
  it("ticker com logo baixado aponta para o arquivo; sem logo, nada", () => {
    expect(logoDoTicker("PETR4")).toMatchObject({ src: "/logos/ticker/PETR4.svg", icone: true });
    expect(logoDoTicker("petr4")?.src).toBe("/logos/ticker/PETR4.svg");
    expect(logoDoTicker("ZZZZ11")).toBeNull();
    expect(logoDoTicker(null)).toBeNull();
  });

  it.each([
    ["BB GESTAO DE RECURSOS DTVM S.A", "/logos/ticker/BBAS3.svg"],
    ["ITAU UNIBANCO ASSET MANAGEMENT LTDA", "/logos/ticker/ITUB4.svg"],
    ["ITAÚ SOBERANO RENDA FIXA SIMPLES FIF DA CIC", "/logos/ticker/ITUB4.svg"],
    ["BANCO BRADESCO S.A.", "/logos/ticker/BBDC4.svg"],
    ["CAIXA DISTRIBUIDORA DE TÍTULOS E VALORES MOBILIÁRIOS S.A.", "/logos/ticker/CXSE3.svg"],
    ["SANTANDER BRASIL GESTÃO DE RECURSOS LTDA", "/logos/ticker/SANB11.svg"],
    ["BTG PACTUAL ASSET MANAGEMENT S/A DTVM", "/logos/ticker/BPAC11.svg"],
    ["XP VISTA ASSET MANAGEMENT LTDA.", "/logos/xp.svg"],
    ["KINEA INVESTIMENTOS LTDA.", "/logos/ticker/KNCR11.svg"],
    ["PATRIA INVESTIMENTOS LTDA", "/logos/patria-claro.svg"],
    ["Tesouro IPCA+ 2045", "/logos/tesouro-nacional.png"],
  ])("marca pelo nome: %s", (nome, src) => {
    expect(logoPorNome(nome)?.src).toBe(src);
  });

  it("não inventa marca: nome sem padrão conhecido fica sem logo", () => {
    expect(logoPorNome("CDB Banco Pequeno S.A.")).toBeNull();
    expect(logoPorNome("ITAÚSA S.A.")).toBeNull(); // holding, não é o banco
  });

  it("gestora com logo descoberto pelos FIIs: casa pelo nome exato", () => {
    expect(logoPorNome("RIO BRAVO INVESTIMENTOS LTDA")?.src).toMatch(/^\/logos\/ticker\/RB/);
    expect(logoPorNome("RIO BRAVO INVESTIMENTOS LTDA E OUTRA COISA")).toBeNull();
  });

  it("ticker vem antes do nome; sem ticker, usa o primeiro nome que casa", () => {
    expect(logoDoAtivo({ ticker: "HGLG11", nomes: ["KINEA"] })?.src).toBe("/logos/ticker/HGLG11.svg");
    expect(logoDoAtivo({ ticker: "SEMLOGO11", nomes: [null, "Fundo X", "KINEA INVESTIMENTOS"] })?.src).toBe("/logos/ticker/KNCR11.svg");
  });

  it("toda marca aponta para um logo que existe", () => {
    const comLogo = new Set(tickers as string[]);
    for (const m of marcas as { marca: string; ticker?: string; arquivo?: string; arquivoEscuro?: string }[]) {
      if (m.ticker) expect(comLogo.has(m.ticker), m.marca).toBe(true);
      else expect(existsSync(path.join(publico, "logos", m.arquivo!)), m.marca).toBe(true);
      if (m.arquivoEscuro) expect(existsSync(path.join(publico, "logos", m.arquivoEscuro)), m.marca).toBe(true);
    }
    for (const t of tickers as string[]) expect(existsSync(path.join(publico, "logos", "ticker", `${t}.svg`)), t).toBe(true);
  });
});
