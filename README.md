# Recomendador de Ativos

Plataforma web que recebe um ativo digitado em texto livre (ex.: `CDB Banco Inter 110% CDI liquidez diária`, `Tesouro IPCA+ 2035`, `HGLG11`) e responde se ele é recomendado, aplicando a filosofia de investimento da casa às características do ativo. Todos os dados exibidos são lidos do Databricks em tempo de execução.

> **Status:** Fase 1 concluída (ETL base de benchmarks e Tesouro Direto). A análise de ativos ainda não está implementada.

## Estrutura do repositório

```
/web          Aplicação Next.js (interface e rotas de servidor)
/etl          ETL no Databricks
  executar.py     Roda o ETL completo com um comando
  coleta.py       Baixa as fontes e envia para o Volume (roda fora do Databricks)
  databricks.yml  Asset Bundle: notebooks e Job
  /notebooks  Notebooks PySpark (config → bronze → silver → gold → qualidade)
  /seeds      Arquivos curados versionados (séries, tipos de título; depois regras e FIIs)
  /sql        Infraestrutura do Unity Catalog (catálogo, schemas, Volume)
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
| 0 | Setup: repositório, app base, teste de acesso às fontes no Databricks | concluída |
| 1 | Databricks: catálogo, camadas, SGS e Tesouro, checagens de qualidade | concluída |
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

### ETL do zero

Pré-requisitos: Python 3.12, [Databricks CLI](https://docs.databricks.com/dev-tools/cli/install.html) e um perfil autenticado (`databricks auth login --host <url-do-workspace> --profile arko`).

```bash
cd etl
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt    # no Linux/macOS: .venv/bin/python
.venv/Scripts/python executar.py --profile arko --recriar
```

O `executar.py` roda tudo em sequência:

1. **Infraestrutura:** cria o catálogo `arko`, os schemas `bronze`, `silver`, `gold`, `config` e `ops` e o Volume `bronze.landing`, se faltarem ([etl/sql/00_infra.sql](etl/sql/00_infra.sql)). Com `--recriar`, apaga os schemas antes.
2. **Coleta** ([etl/coleta.py](etl/coleta.py)): baixa as fontes públicas fora do Databricks e envia os arquivos brutos, sem alteração, para o Volume, com um manifesto (URL, tamanho, SHA-256). O motivo de a coleta rodar fora do Databricks está em [D-009](docs/decisoes.md#d-009--download-fora-do-databricks-e-ingestão-por-volume).
3. **Deploy:** publica os notebooks e o Job do Asset Bundle ([etl/databricks.yml](etl/databricks.yml)).
4. **Job `etl-arko`** no compute serverless: `config → bronze → silver → gold → qualidade`. O Job falha se alguma checagem de qualidade grave não passar.

Outras opções: `--sem-coleta` reprocessa os arquivos já enviados; `--fontes sgs,tesouro` coleta só algumas fontes; `--catalogo` troca o catálogo.

### Teste de acesso às fontes (Fase 0)

1. No Databricks, importe `etl/notebooks/00_teste_acesso_fontes.py` (Workspace > Import, ou conectando este repositório em Git folders).
2. Rode todas as células com o compute serverless.
3. A última célula lista as fontes sem acesso. Para essas, o ETL usa o plano B: baixar o arquivo fora do Databricks e enviá-lo para um Volume do Unity Catalog.

**Resultado em 06/12/2026 (Databricks Free Edition):** nenhuma das 7 fontes acessível a partir do compute serverless, todas com falha de DNS. O ETL usa o plano B; ver [D-009](docs/decisoes.md#d-009--download-fora-do-databricks-e-ingestão-por-volume).

## Modelo das tabelas

Catálogo `arko` no Unity Catalog, com tabelas Delta. Cada camada é recriada por inteiro a cada execução (idempotente), exceto `ops.dq_resultados`, que acumula o histórico das checagens.

| Schema | Tabela | Grão | Conteúdo |
| --- | --- | --- | --- |
| `bronze` | Volume `landing` | arquivo | Arquivos brutos, em `<fonte>/<coleta_id>/`, com um `manifesto.json` por coleta |
| `bronze` | `coleta_manifesto` | arquivo coletado | Fonte, id da coleta, URL, tamanho e SHA-256 |
| `bronze` | `sgs_serie` | valor por coleta | Séries do SGS como texto, de todas as coletas |
| `bronze` | `tesouro_preco_taxa` | linha do CSV por coleta | Preços e taxas do Tesouro como texto, de todas as coletas |
| `config` | `series_sgs` | série | Código SGS, índice (CDI, SELIC, IPCA), unidade, periodicidade, início |
| `config` | `titulos_publicos_tipos` | tipo de título | Indexador, juros semestrais, categoria, ajuste do ano no nome |
| `silver` | `sgs_serie` | série × data | Valor em percentual do período, sem duplicidade |
| `silver` | `tesouro_preco_taxa` | título × data | Taxas (% a.a.) e preços (R$) tipados, sem duplicidade |
| `gold` | `fato_benchmark` | índice × data | Variação do período e `indice_acumulado`, para rentabilidade em qualquer janela |
| `gold` | `dim_titulo_publico` | título (tipo + vencimento) | Nome de exibição, indexador, vencimento, primeira e última data, se ainda é negociado |
| `gold` | `fato_titulo_preco` | título × data | Taxa de compra e venda, PU de compra, venda e base |
| `ops` | `dq_resultados` | checagem × execução | Severidade, status, ocorrências e exemplos de cada checagem |

Rentabilidade de um benchmark entre duas datas: `indice_acumulado(fim) / indice_acumulado(início) - 1`.

As checagens de qualidade e a regra que decide quando o Job falha estão em [D-012](docs/decisoes.md#d-012--severidade-das-checagens-de-qualidade).

## Decisões

As decisões tomadas onde o enunciado não define estão em [docs/decisoes.md](docs/decisoes.md).

## Seções a completar

O enunciado pede estas seções no README final. Cada uma é preenchida na fase indicada.

- **Arquitetura:** Fase 4.
- **Fontes de dados:** Fase 2 (lista inicial em [D-005](docs/decisoes.md#d-005--fontes-públicas)).
- **Modelo das tabelas:** benchmarks e Tesouro prontos; fundos, emissores, ações, FIIs e regras entram na Fase 2.
- **Como rodar o ETL do zero:** pronto; novas fontes entram na Fase 2.
- **Como uma regra é avaliada:** Fase 3.
- **O que ficou de fora:** Fase 8.
