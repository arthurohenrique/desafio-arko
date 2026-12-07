import { describe, expect, it } from "vitest";

import { chaveDoCliente, criarLimitador } from "./limite";

describe("limite de requisições", () => {
  it("permite até o máximo e bloqueia o seguinte, com o tempo de espera", () => {
    const limite = criarLimitador({ maximo: 3, janelaMs: 60_000 });
    expect(limite.verificar("a", 0).restantes).toBe(2);
    limite.verificar("a", 1_000);
    expect(limite.verificar("a", 2_000)).toEqual({ permitido: true, restantes: 0, tentarEmSegundos: 0 });
    expect(limite.verificar("a", 10_000)).toEqual({ permitido: false, restantes: 0, tentarEmSegundos: 50 });
  });

  it("libera conforme a janela desliza", () => {
    const limite = criarLimitador({ maximo: 2, janelaMs: 60_000 });
    limite.verificar("a", 0);
    limite.verificar("a", 30_000);
    expect(limite.verificar("a", 59_000).permitido).toBe(false);
    expect(limite.verificar("a", 60_001).permitido).toBe(true);
  });

  it("conta cada cliente à parte", () => {
    const limite = criarLimitador({ maximo: 1, janelaMs: 60_000 });
    expect(limite.verificar("a", 0).permitido).toBe(true);
    expect(limite.verificar("b", 0).permitido).toBe(true);
    expect(limite.verificar("a", 0).permitido).toBe(false);
  });

  it("não guarda mais clientes que o teto", () => {
    const limite = criarLimitador({ maximo: 1, janelaMs: 60_000, maxChaves: 2 });
    limite.verificar("a", 0);
    limite.verificar("b", 0);
    limite.verificar("c", 0); // descarta "a", o mais antigo
    expect(limite.verificar("a", 1).permitido).toBe(true);
  });

  it("usa o primeiro IP de x-forwarded-for", () => {
    const req = new Request("http://x", { headers: { "x-forwarded-for": "200.1.2.3, 10.0.0.1" } });
    expect(chaveDoCliente(req)).toBe("200.1.2.3");
    expect(chaveDoCliente(new Request("http://x"))).toBe("local");
  });
});
