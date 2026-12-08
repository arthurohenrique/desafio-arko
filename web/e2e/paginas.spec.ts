/** Auditoria, barra do topo e layout no celular. */

import { expect, test, type Page } from "@playwright/test";

/** Junta os erros do console e da página (ex.: "useInsertionEffect must not schedule updates"). */
function errosDoConsole(page: Page) {
  const erros: string[] = [];
  page.on("pageerror", (e) => erros.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) erros.push(m.text());
  });
  return erros;
}

test("Auditoria: lista ou explica por que está desligada", async ({ page }) => {
  await page.goto("/auditoria");
  await expect(page.getByRole("heading", { level: 1, name: "Auditoria" })).toBeVisible();
  await expect(page.getByText(/Últimas \d+ consultas|Auditoria desligada|Nenhuma consulta ainda/)).toBeVisible();
});

test("navegação pela barra do topo", async ({ page }) => {
  await page.goto("/");
  const barra = page.getByRole("navigation", { name: "Principal" });
  await barra.getByRole("link", { name: "Auditoria" }).click();
  await expect(page).toHaveURL(/\/auditoria$/);
  await expect(barra.getByRole("link", { name: "Auditoria" })).toHaveAttribute("aria-current", "page");
  await barra.getByRole("link", { name: /Recomendador/ }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("sem rolagem horizontal em nenhuma tela", async ({ page }) => {
  for (const caminho of ["/", "/?q=HGLG11", "/auditoria"]) {
    await page.goto(caminho);
    if (caminho.includes("q=")) await expect(page.locator("#titulo-resultado")).toBeVisible();
    else await page.waitForLoadState("networkidle");
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sobra, caminho).toBeLessThanOrEqual(0);
  }
});

test("botões Voltar e Avançar seguem o histórico e desabilitam sem destino", async ({ page }) => {
  const erros = errosDoConsole(page);
  await page.goto("/");
  const historico = page.getByRole("group", { name: "Histórico" });
  const voltar = historico.getByRole("button", { name: "Voltar" });
  const avancar = historico.getByRole("button", { name: "Avançar" });
  await expect(voltar).toBeDisabled();
  await expect(avancar).toBeDisabled();

  await page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: "Auditoria" }).click();
  await expect(page).toHaveURL(/\/auditoria$/);
  await expect(voltar).toBeEnabled();
  await expect(avancar).toBeDisabled();

  await voltar.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(avancar).toBeEnabled();

  await avancar.click();
  await expect(page).toHaveURL(/\/auditoria$/);
  await expect(avancar).toBeDisabled();
  expect(erros).toEqual([]);
});

test("o título do site volta para a tela inicial, inclusive de dentro de uma análise", async ({ page }) => {
  const erros = errosDoConsole(page);
  const titulo = page.getByRole("navigation", { name: "Principal" }).getByRole("link", { name: /Recomendador|Início/ });

  await page.goto("/auditoria");
  await titulo.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole("heading", { level: 1, name: "Qual ativo você quer analisar?" })).toBeVisible();

  await page.goto("/?q=HGLG11");
  await expect(page.locator("#titulo-resultado")).toBeVisible();
  await titulo.click();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("#titulo-resultado")).toHaveCount(0);
  await expect(page.getByRole("searchbox", { name: "Ativo para analisar" })).toHaveValue("");
  await expect(page.getByRole("region", { name: /Exemplos/ })).toBeVisible();

  // Voltar reabre a análise.
  await page.getByRole("button", { name: "Voltar" }).click();
  await expect(page.locator("#titulo-resultado")).toContainText("PÁTRIA LOG");
  expect(erros).toEqual([]);
});
