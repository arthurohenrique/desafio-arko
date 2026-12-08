/**
 * Acessibilidade automática com axe (WCAG 2.1 AA), no claro e no escuro, em todas as telas e
 * num resultado completo (com regras, tabela de fundamentos e gráfico abertos).
 */

import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const TELAS = [
  { nome: "início", caminho: "/" },
  { nome: "resultado", caminho: "/?q=HGLG11", espera: "#titulo-resultado" },
  { nome: "resultado simulado", caminho: "/?q=CDB%20Banco%20Ita%C3%BA%20100%25%20CDI%20liquidez%20di%C3%A1ria", espera: "#titulo-resultado" },
  { nome: "auditoria", caminho: "/auditoria" },
];

async function violacoes(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  return violations.map((v) => `${v.id} (${v.impact}): ${v.help}\n  ${v.nodes.map((n) => n.target.join(" ")).slice(0, 5).join("\n  ")}`);
}

for (const esquema of ["light", "dark"] as const) {
  test.describe(`axe, tema ${esquema === "light" ? "claro" : "escuro"}`, () => {
    test.use({ colorScheme: esquema });

    for (const tela of TELAS) {
      test(tela.nome, async ({ page }) => {
        await page.goto(tela.caminho);
        if (tela.espera) await page.locator(tela.espera).first().waitFor();
        else await page.waitForLoadState("networkidle");
        // O resultado entra com um fade: no meio dele o texto ainda está semitransparente e o axe
        // mediria um contraste que a pessoa não vê. Espera as animações finitas terminarem.
        await page.evaluate(() =>
          Promise.all(document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => undefined))),
        );
        // Abre o conteúdo recolhido para o axe ver tudo.
        await page.locator("details").evaluateAll((todos) => todos.forEach((d) => ((d as HTMLDetailsElement).open = true)));
        expect(await violacoes(page)).toEqual([]);
      });
    }
  });
}
