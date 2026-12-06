# Recomendador de Ativos

Plataforma web que recebe um ativo digitado em texto livre (ex.: `CDB Banco Inter 110% CDI liquidez diária`, `Tesouro IPCA+ 2035`, `HGLG11`) e responde se ele é recomendado, aplicando a filosofia de investimento da casa às características do ativo. Todos os dados exibidos são lidos do Databricks em tempo de execução.

> **Status:** Fase 0 (setup). A análise de ativos ainda não está implementada.

## Estrutura do repositório

```
/web          Aplicação Next.js (interface e rotas de servidor)
/etl          ETL no Databricks
  /notebooks  Notebooks PySpark (bronze → silver → gold)
  /seeds      Arquivos curados versionados (regras, parâmetros, cadastro de FIIs)
/docs         Registro de decisões e diagramas
```

## Stack

| Camada | Tecnologia |
| --- | --- |
| Interface e API | Next.js (App Router), TypeScript, Tailwind CSS |
| Hospedagem | Vercel |
| Dados | Databricks (Unity Catalog, tabelas Delta, SQL Warehouse) |
| Acesso aos dados | SQL Statement API do Databricks |
| Login e auditoria | Supabase (não guarda dados de ativos; ver [D-001](docs/decisoes.md#d-001--papel-do-supabase-só-login-e-auditoria)) |
| Interpretação da entrada | Regex e tabelas de referência, sem LLM ([D-002](docs/decisoes.md#d-002--sem-llm)) |

## Plano de execução

| Fase | Entrega | Status |
| --- | --- | --- |
| 0 | Setup: repositório, app base, teste de acesso às fontes no Databricks | em andamento |
| 1 | Databricks: catálogo, camadas, SGS e Tesouro, checagens de qualidade | pendente |
| 2 | Databricks: emissores, fundos da CVM, ações e FIIs, regras e parâmetros | pendente |
| 3 | Motor de regras em TypeScript, com testes | pendente |
| 4 | Backend Next.js lendo do Databricks | pendente |
| 5 | Design system baseado no Apple HIG | pendente |
| 6 | Telas: análise, auditoria, regras, dados | pendente |
| 7 | Robustez: testes e2e, acessibilidade, warm-up | pendente |
| 8 | Entrega: README final, vídeo, apresentação | pendente |

## Como rodar

### Aplicação web

```bash
cd web
pnpm install
cp .env.example .env.local   # preencha as variáveis
pnpm dev
```

### Teste de acesso às fontes (Fase 0)

1. No Databricks, importe `etl/notebooks/00_teste_acesso_fontes.py` (Workspace > Import, ou conectando este repositório em Git folders).
2. Rode todas as células com o compute serverless.
3. A última célula lista as fontes sem acesso. Para essas, o ETL usa o plano B: baixar o arquivo fora do Databricks e enviá-lo para um Volume do Unity Catalog.

**Resultado em 06/12/2026 (Databricks Free Edition):** nenhuma das 7 fontes acessível a partir do compute serverless, todas com falha de DNS. O ETL usa o plano B; ver [D-009](docs/decisoes.md#d-009--download-fora-do-databricks-e-ingestão-por-volume).

## Decisões

As decisões tomadas onde o enunciado não define estão em [docs/decisoes.md](docs/decisoes.md).

## Seções a completar

O enunciado pede estas seções no README final. Cada uma é preenchida na fase indicada.

- **Arquitetura:** Fase 4.
- **Fontes de dados:** Fase 2 (lista inicial em [D-005](docs/decisoes.md#d-005--fontes-públicas)).
- **Modelo das tabelas:** Fases 1 e 2.
- **Como rodar o ETL do zero:** Fase 2.
- **Como uma regra é avaliada:** Fase 3.
- **O que ficou de fora:** Fase 8.
