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

test("a análise fica na URL e o voltar do navegador funciona", async ({ page }) => {
  await page.goto("/?q=MXRF11");
  await expect(page.locator("#titulo-resultado")).toBeVisible();
  await expect(page.getByRole("searchbox")).toHaveValue("MXRF11");

  await page.getByRole("searchbox").fill("HGLG11");
  await page.getByRole("searchbox").press("Enter");
  await expect(page).toHaveURL(/q=HGLG11/);
  await expect(page.locator("#titulo-resultado")).toContainText("PÁTRIA LOG");

  await page.goBack();
  await expect(page).toHaveURL(/q=MXRF11/);
  await expect(page.getByRole("searchbox")).toHaveValue("MXRF11");
});

test("tocar num card de exemplo abre a análise", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /^Ação Petrobras/ }).click();
  await expect(page).toHaveURL(/q=Petrobras/);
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
