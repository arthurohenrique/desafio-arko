/**
 * Fluxo principal com dados reais: os quatro exemplos do enunciado, ativo desconhecido, gráfico,
 * URL compartilhável e estados de erro.
 */

import { expect, test, type Page } from "@playwright/test";

async function analisar(page: Page, texto: string) {
  await page.goto("/");
  const busca = page.getByRole("searchbox", { name: "Ativo para analisar" });
  await busca.fill(texto);
  await busca.press("Enter");
  const titulo = page.locator("#titulo-resultado");
  await expect(titulo).toBeVisible();
  return page.locator("article");
}

const regraDecisiva = (resultado: ReturnType<Page["locator"]>, nome: string) =>
  resultado.getByRole("region", { name: "Regras que decidiram" }).getByRole("listitem").filter({ hasText: nome });

test.describe("exemplos do enunciado", () => {
  test("CDB Itaú 100% CDI liquidez diária: recomenda com condição, para a reserva", async ({ page }) => {
    const r = await analisar(page, "CDB Banco Itaú 100% CDI liquidez diária");
    await expect(r.getByText("Recomenda com condição", { exact: true })).toBeVisible();
    await expect(r.getByText(/Objetivo: Reserva de emergência/)).toBeVisible();
    await expect(regraDecisiva(r, "O FGC não é carta branca")).toContainText("Atende");
    await expect(r.getByRole("region", { name: /Rentabilidade contra CDI/ })).toContainText("Simulação");
  });

  test("CDB Banco Pequeno 130% CDI: não recomenda, o FGC não é carta branca", async ({ page }) => {
    const r = await analisar(page, "CDB Banco Pequeno S.A. 130% CDI vencimento 2028");
    await expect(r.getByText("Não recomenda", { exact: true })).toBeVisible();
    await expect(regraDecisiva(r, "O FGC não é carta branca")).toContainText("Viola");
    await expect(r.getByText("Nenhum objetivo da filosofia")).toBeVisible();
  });

  test("HGLG11: recomenda para a aposentadoria, com fundamentos, DY e gráfico", async ({ page }) => {
    const r = await analisar(page, "HGLG11");
    await expect(r.getByText("Recomenda", { exact: true })).toBeVisible();
    await expect(r.getByText(/Objetivo: Aposentadoria/)).toBeVisible();
    await expect(regraDecisiva(r, "Multi-multi-multi")).toContainText("Atende");

    const fundamentos = r.getByRole("region", { name: "Fundamentos" });
    for (const rotulo of ["Imóveis para renda", "Estados", "Vacância média", "Cotistas"]) {
      await expect(fundamentos.getByRole("term").filter({ hasText: rotulo })).toBeVisible();
    }
    await expect(r.getByRole("region", { name: "Dividend yield (12 meses)" })).toContainText("%");
    await expect(r.getByRole("region", { name: /Rentabilidade contra IFIX/ })).toBeVisible();
  });

  test("Tesouro IPCA+ 2045: não recomenda, vencimento de 2040 em diante", async ({ page }) => {
    const r = await analisar(page, "Tesouro IPCA+ 2045");
    await expect(r.getByText("Não recomenda", { exact: true })).toBeVisible();
    await expect(regraDecisiva(r, "Vencimento de 2040 em diante")).toContainText("Viola");
    // Resposta "por que não": a alternativa aparece junto da regra.
    await expect(regraDecisiva(r, "Vencimento de 2040 em diante")).toContainText("Alternativa:");
  });
});

test("ativo desconhecido gera resposta honesta, sem erro na tela", async ({ page }) => {
  const r = await analisar(page, "zzqx ativo que nao existe");
  await expect(r.getByText("Não recomenda", { exact: true })).toBeVisible();
  await expect(r.getByText(/Não consegui identificar/).first()).toBeVisible();
  // O Next tem um anunciador de rota com role="alert"; o que importa é nenhum alerta no conteúdo.
  await expect(page.locator("main").getByRole("alert")).toHaveCount(0);
});

test("gráfico: troca de janela, leitura pelo teclado e tabela", async ({ page }) => {
  const r = await analisar(page, "HGLG11");
  const grafico = r.getByRole("region", { name: /Rentabilidade contra/ });

  const janela24 = grafico.getByRole("radio", { name: "24 meses" });
  await janela24.click();
  await expect(janela24).toHaveAttribute("aria-checked", "true");

  const area = grafico.getByRole("group", { name: /Gráfico de retorno acumulado/ });
  await area.focus();
  await page.keyboard.press("ArrowLeft");
  await expect(grafico.locator("p[aria-live=polite]")).toContainText(/de 20\d\d: ativo [+-]?\d/);

  await grafico.getByText("Ver valores mês a mês").click();
  // 24 meses + o mês-base = 25 linhas.
  await expect(grafico.getByRole("table").locator("tbody tr")).toHaveCount(25);
});

test("o endereço fica limpo, e voltar e recarregar continuam funcionando", async ({ page }) => {
  await page.goto("/?q=MXRF11");
  await expect(page.locator("#titulo-resultado")).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveValue("MXRF11");
  await expect(page).toHaveURL(/\/$/); // o link de entrada vira só o domínio

  await page.getByRole("searchbox").fill("CDB Banco Inter 110% CDI liquidez diária");
  await page.getByRole("searchbox").press("Enter");
  await expect(page.locator("#titulo-resultado")).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  // A consulta fica no histórico da aba: recarregar refaz a mesma análise.
  await page.reload();
  await expect(page.getByRole("searchbox")).toHaveValue("CDB Banco Inter 110% CDI liquidez diária");
  await expect(page.locator("#titulo-resultado")).toBeVisible();

  await page.goBack();
  await expect(page.getByRole("searchbox")).toHaveValue("MXRF11");
  await expect(page).toHaveURL(/\/$/);
});

test("tocar num card de exemplo abre a análise", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Ação Petrobras/ }).click();
  await expect(page).toHaveURL(/\/$/); // endereço limpo: só o domínio
  await expect(page.locator("#titulo-resultado")).toContainText(/PETROBRAS|PETR/i);
  await expect(page.getByRole("searchbox", { name: "Ativo para analisar" })).toHaveValue("Petrobras");
});

test.describe("estados de erro", () => {
  test("Databricks fora do ar: mensagem e botão para tentar de novo", async ({ page }) => {
    let chamadas = 0;
    await page.route("**/api/analisar", async (rota) => {
      chamadas++;
      if (chamadas === 1) {
        await rota.fulfill({ status: 503, json: { erro: "Não consegui consultar a base de dados agora. Tente de novo em alguns segundos." } });
      } else {
        await rota.continue();
      }
    });
    await page.goto("/?q=HGLG11");
    const alerta = page.locator("main").getByRole("alert");
    await expect(alerta).toContainText("Não deu para analisar agora");
    await alerta.getByRole("button", { name: "Tentar de novo" }).click();
    await expect(page.locator("#titulo-resultado")).toBeVisible();
  });

  test("limite de requisições: explica quanto esperar", async ({ page }) => {
    await page.route("**/api/analisar", (rota) =>
      rota.fulfill({ status: 429, headers: { "Retry-After": "42" }, json: { erro: "Muitas análises em pouco tempo. Tente de novo em 42 s." } }),
    );
    await page.goto("/?q=HGLG11");
    await expect(page.locator("main").getByRole("alert")).toContainText("Tente de novo em 42 s");
  });

  test("a API recusa texto vazio e texto longo demais", async ({ request }) => {
    expect((await request.post("/api/analisar", { data: { texto: "  " } })).status()).toBe(400);
    expect((await request.post("/api/analisar", { data: { texto: "x".repeat(201) } })).status()).toBe(400);
    expect((await request.post("/api/analisar", { data: "não é json", headers: { "Content-Type": "application/json" } })).status()).toBe(400);
  });
});

test.describe("rolagem infinita dos exemplos", () => {
  const cards = (page: Page) => page.getByRole("region", { name: /Exemplos/ }).getByRole("listitem").getByRole("button");

  test("ao chegar no fim, carrega exemplos reais da base", async ({ page }) => {
    await page.goto("/");
    await expect(cards(page)).toHaveCount(7);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => cards(page).count(), { timeout: 45_000 }).toBeGreaterThan(7);
    // Os exemplos da base são de classes variadas e abrem a análise como os outros.
    await expect(page.getByRole("region", { name: /Exemplos/ })).toContainText("Fundo de investimento");
    await cards(page).filter({ hasText: "Título público" }).nth(1).click();
    await expect(page.locator("#titulo-resultado")).toContainText(/^Tesouro /);
  });

  test("falha ao carregar: mensagem e botão para tentar de novo", async ({ page }) => {
    await page.route("**/api/exemplos**", (rota) => rota.fulfill({ status: 503, json: { erro: "Não consegui carregar mais exemplos agora." } }));
    await page.goto("/");
    // No celular, os exemplos do enunciado ocupam mais de uma tela: a carga só começa ao rolar.
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect(page.getByText("Não consegui carregar mais exemplos agora.")).toBeVisible();
    await page.unroute("**/api/exemplos**");
    await page.getByRole("button", { name: "Tentar de novo" }).click();
    await expect.poll(() => cards(page).count(), { timeout: 45_000 }).toBeGreaterThan(7);
  });
});

test.describe("busca por nome, tipo e com erro de digitação", () => {
  // Com o tipo no texto, o Enter analisa direto, e a resposta avisa quando o nome não casou exato.
  const casos = [
    { texto: "ação petrobas", ativo: /PETROBRAS/, aviso: /Não achei "petrobas" exatamente/ },
    { texto: "ação magazine luisa", ativo: /MAGAZINE LUIZA/, aviso: /Não achei "magazine luisa" exatamente/ },
    { texto: "ação vale", ativo: /^VALE$/, aviso: null },
    { texto: "fii kinea rendimentos", ativo: /KINEA RENDIMENTOS/, aviso: null },
    { texto: "tesoro ipca 2045", ativo: /Tesouro IPCA\+ 2045/, aviso: /Corrigi “tesoro” para “tesouro”/ },
    { texto: "fundo bb renda fixa curto prazo automatico", ativo: /BB RENDA FIXA CURTO PRAZO AUTOMÁTICO/, aviso: /^Encontrei \d+ fundos com "bb renda fixa/ },
  ];
  for (const { texto, ativo, aviso } of casos) {
    test(`“${texto}” encontra o ativo certo`, async ({ page }) => {
      const r = await analisar(page, texto);
      await expect(page.locator("#titulo-resultado")).toHaveText(ativo);
      if (aviso) await expect(r.getByText(aviso)).toBeVisible();
    });
  }

  test("emissor de CDB com erro de digitação, com aviso", async ({ page }) => {
    const r = await analisar(page, "CDB Bradeco 100% CDI liquidez diária");
    await expect(r.getByText(/Não achei o emissor "bradeco" exatamente; entendi como BANCO BRADESCO/)).toBeVisible();
  });
});

test.describe("cards filtrados ao digitar e Enter", () => {
  const cardsDaBusca = (page: Page) => page.getByRole("region", { name: /Ativos da base para/ }).getByRole("listitem").getByRole("button");

  test("digitar filtra os cards pelo nome, com tolerância a erro", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("searchbox", { name: "Ativo para analisar" }).fill("petrob");
    await expect(page.getByRole("heading", { name: /Ativos da base para “petrob”/ })).toBeVisible();
    await expect(cardsDaBusca(page).filter({ hasText: "PETR4" })).toBeVisible();
    // Os exemplos que não têm nada a ver somem.
    await expect(cardsDaBusca(page).filter({ hasText: "HGLG11" })).toHaveCount(0);
  });

  test("Enter com nome só parecido espera a escolha de um card", async ({ page }) => {
    await page.goto("/");
    const busca = page.getByRole("searchbox", { name: "Ativo para analisar" });
    await busca.fill("kinea");
    await busca.press("Enter");
    await expect(page.getByText("Não achei um ativo chamado “kinea”")).toBeVisible();
    await expect(page.locator("#titulo-resultado")).toHaveCount(0);

    await cardsDaBusca(page).filter({ hasText: "KNCR11" }).click();
    await expect(page.locator("#titulo-resultado")).toContainText("KINEA");
  });

  test("Enter com o nome exato ou com características analisa direto", async ({ page }) => {
    await analisar(page, "Petrobras");
    await expect(page.locator("#titulo-resultado")).toContainText("PETROBRAS");
    await analisar(page, "CDB Banco Inter 110% CDI liquidez diária");
    await expect(page.locator("#titulo-resultado")).toContainText("CDB Banco Inter");
  });

  test("digitar outra coisa depois de uma análise volta aos cards", async ({ page }) => {
    await analisar(page, "HGLG11");
    await page.getByRole("searchbox", { name: "Ativo para analisar" }).fill("vale");
    await expect(page.getByRole("heading", { name: /Ativos da base para “vale”/ })).toBeVisible();
    await expect(page.locator("#titulo-resultado")).toHaveCount(0);
  });
});

test.describe("espera da análise conforme o banco", () => {
  /** Marca se a espera completa (com as etapas) chegou a aparecer, antes de enviar a busca. */
  async function vigiarEsperaCompleta(page: Page) {
    await page.evaluate(() => {
      const w = window as unknown as { esperaCompleta: boolean };
      w.esperaCompleta = false;
      new MutationObserver(() => {
        if (document.querySelector("#titulo-carregando")) w.esperaCompleta = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
  }
  const esperaCompletaApareceu = (page: Page) => page.evaluate(() => (window as unknown as { esperaCompleta: boolean }).esperaCompleta);

  test("banco frio: mostra as etapas e marca todas antes do resultado", async ({ page }) => {
    await page.route("**/api/estado", (rota) => rota.fulfill({ json: { estado: "STOPPED", frio: true } }));
    await page.goto("/");
    await vigiarEsperaCompleta(page);
    const busca = page.getByRole("searchbox", { name: "Ativo para analisar" });
    await busca.fill("PETR4");
    await busca.press("Enter");
    await expect(page.locator("#titulo-carregando")).toBeVisible();
    await expect(page.locator("ol li").filter({ hasText: "Pesquisando no Databricks" })).toBeVisible();
    await expect(page.locator("#titulo-resultado")).toBeVisible({ timeout: 60_000 });
    expect(await esperaCompletaApareceu(page)).toBe(true);
  });

  test("banco quente: só o indicador discreto, sem a tela de etapas", async ({ page }) => {
    // Resposta real, servida na hora: o teste não depende da velocidade do Databricks.
    const real = await page.request.post("/api/analisar", { data: { texto: "PETR4" }, timeout: 60_000 });
    expect(real.ok()).toBe(true);
    const corpo = await real.json();
    await page.route("**/api/estado", (rota) => rota.fulfill({ json: { estado: "RUNNING", frio: false } }));
    await page.route("**/api/analisar", (rota) => rota.fulfill({ json: corpo }));
    await page.goto("/");
    await vigiarEsperaCompleta(page);
    const busca = page.getByRole("searchbox", { name: "Ativo para analisar" });
    await busca.fill("PETR4");
    await busca.press("Enter");
    await expect(page.locator("#titulo-resultado")).toBeVisible();
    expect(await esperaCompletaApareceu(page)).toBe(false);
  });
});
