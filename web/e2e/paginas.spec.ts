/** Telas de apoio (Regras, Dados, Auditoria) e o layout no celular. */

import { expect, test } from "@playwright/test";

test("Regras: filosofia lida do Databricks", async ({ page }) => {
  await page.goto("/regras");
  await expect(page.getByRole("heading", { level: 1, name: "Regras" })).toBeVisible();
  await expect(page.getByText(/\d+ regras e \d+ parâmetros/)).toBeVisible();
  await expect(page.getByRole("region", { name: "4.1 Ordem de alocação (objetivos)" }).getByRole("listitem")).toHaveCount(5);
  await expect(page.getByRole("heading", { level: 3, name: "O FGC não é carta branca: só banco grande" })).toBeVisible();
});

test("Dados: qualidade, fontes e tabelas", async ({ page }) => {
  await page.goto("/dados");
  await expect(page.getByText(/checagens/).first()).toBeVisible();
  await expect(page.getByRole("region", { name: "Fontes" })).toContainText("CDI, Selic e IPCA");
  await expect(page.getByRole("region", { name: "Tabelas · gold" })).toContainText("dim_fii");
});

test("Auditoria: lista ou explica por que está desligada", async ({ page }) => {
  await page.goto("/auditoria");
  await expect(page.getByRole("heading", { level: 1, name: "Auditoria" })).toBeVisible();
  await expect(page.getByText(/Últimas \d+ consultas|Auditoria desligada|Nenhuma consulta ainda/)).toBeVisible();
});

test("navegação pela barra do topo", async ({ page }) => {
  await page.goto("/");
  const barra = page.getByRole("navigation", { name: "Principal" });
  await barra.getByRole("link", { name: "Regras" }).click();
  await expect(page).toHaveURL(/\/regras$/);
  await expect(barra.getByRole("link", { name: "Regras" })).toHaveAttribute("aria-current", "page");
  await barra.getByRole("link", { name: /Recomendador/ }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("sem rolagem horizontal em nenhuma tela", async ({ page }) => {
  for (const caminho of ["/", "/?q=HGLG11", "/regras", "/dados", "/auditoria"]) {
    await page.goto(caminho);
    if (caminho.includes("q=")) await expect(page.locator("#titulo-resultado")).toBeVisible();
    else await page.waitForLoadState("networkidle");
    const sobra = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(sobra, caminho).toBeLessThanOrEqual(0);
  }
});
