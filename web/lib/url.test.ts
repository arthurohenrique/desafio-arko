import { describe, expect, it } from "vitest";

import { consultaAtual, linkDaConsulta } from "./url";

describe("consulta fora do endereço", () => {
  it("a consulta da entrada do histórico vale mais que o endereço", () => {
    expect(consultaAtual({ consulta: "HGLG11" }, "")).toBe("HGLG11");
    expect(consultaAtual({ consulta: " Tesouro IPCA+ 2045 " }, "?q=outra")).toBe("Tesouro IPCA+ 2045");
  });

  it("link de entrada /?q= ainda abre a análise", () => {
    const link = linkDaConsulta("CDB Banco Inter 110% CDI liquidez diária");
    expect(link).toBe("/?q=CDB%20Banco%20Inter%20110%25%20CDI%20liquidez%20di%C3%A1ria");
    expect(consultaAtual(null, link.slice(1))).toBe("CDB Banco Inter 110% CDI liquidez diária");
  });

  it("sem consulta no histórico nem no endereço, é a tela inicial", () => {
    expect(consultaAtual(null, "")).toBe("");
    expect(consultaAtual({ __NA: true }, "")).toBe(""); // estado interno do Next, sem consulta
  });
});
