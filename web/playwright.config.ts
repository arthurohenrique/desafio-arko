/**
 * Testes de ponta a ponta com dados reais do Databricks.
 *
 * - Sem E2E_URL: gera o build de produção e sobe `next start` na porta 3100.
 * - Com E2E_URL (ex.: a URL da Vercel): roda contra o ambiente publicado.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

import { defineConfig, devices } from "@playwright/test";

const urlExterna = process.env.E2E_URL;
const PORTA = 3100;

/**
 * O build de produção não usa o Databricks CLI (só DATABRICKS_TOKEN). Para rodar localmente sem
 * criar um token pessoal, pega um token temporário do CLI e passa só para o servidor de teste.
 */
function tokenParaTeste(): string | undefined {
  if (urlExterna || process.env.DATABRICKS_TOKEN) return process.env.DATABRICKS_TOKEN;
  const local = existsSync(".env.local") ? readFileSync(".env.local", "utf8").split(/\r?\n/) : [];
  const variavel = (nome: string) =>
    process.env[nome] ??
    local
      .find((linha) => linha.startsWith(`${nome}=`))
      ?.slice(nome.length + 1)
      .trim();
  const perfil = variavel("DATABRICKS_CONFIG_PROFILE");
  if (!perfil) return undefined;
  const saida = execFileSync(variavel("DATABRICKS_CLI") || "databricks", ["auth", "token", "--profile", perfil], { encoding: "utf8" });
  return (JSON.parse(saida) as { access_token: string }).access_token;
}

const token = urlExterna ? undefined : tokenParaTeste();

export default defineConfig({
  testDir: "e2e",
  // O warehouse serverless pode levar alguns segundos para acordar na primeira consulta.
  timeout: 90_000,
  expect: { timeout: 45_000 },
  fullyParallel: true,
  workers: 3,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"]],
  use: {
    baseURL: urlExterna ?? `http://localhost:${PORTA}`,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "celular", use: { ...devices["Pixel 7"] }, testIgnore: /acessibilidade/ },
  ],
  webServer: urlExterna
    ? undefined
    : {
        command: `pnpm build && pnpm start -p ${PORTA}`,
        url: `http://localhost:${PORTA}/api/health`,
        timeout: 240_000,
        reuseExistingServer: !process.env.CI,
        // Os testes fazem dezenas de análises seguidas do mesmo IP.
        env: { LIMITE_ANALISES_POR_MINUTO: "1000", ...(token ? { DATABRICKS_TOKEN: token } : {}) },
      },
});
