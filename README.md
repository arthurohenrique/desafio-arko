# Recomendador de Ativos

Plataforma web que recebe um ativo digitado em texto livre (ex.: `CDB Banco Inter 110% CDI liquidez diária`, `Tesouro IPCA+ 2035`, `HGLG11`) e responde se ele é recomendado, aplicando a filosofia de investimento da casa às características do ativo. Todos os dados exibidos são lidos do Databricks em tempo de execução.

> **Status:** Fase 2 concluída: o ETL carrega no Databricks benchmarks, Tesouro, bancos, fundos, FIIs, ações, cotações e as regras da filosofia. A análise de ativos (motor de regras e aplicação) ainda não está implementada.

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
| 2 | Databricks: emissores, fundos da CVM, ações e FIIs, regras e parâmetros | concluída |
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
4. **Job `etl-arko`** no compute serverless: `config`, depois os domínios em paralelo (mercado, instituições → fundos, FIIs, cotações → companhias), depois `rentabilidade` e `qualidade`. Cada domínio grava bronze, silver e gold. O Job falha se alguma checagem de qualidade grave não passar.

Outras opções: `--sem-coleta` reprocessa os arquivos já enviados; `--fontes sgs,tesouro` coleta só algumas fontes; `--catalogo` troca o catálogo.

A coleta completa baixa cerca de 570 MB, 408 MB deles do informe diário de fundos (37 meses). Execução do zero medida em 06/12/2026: cerca de 35 minutos de coleta (o envio do informe diário toma 23) e 6 minutos de Job. Numa nova coleta sem `--recriar`, os meses fechados do informe diário que já estão no Volume não são baixados de novo.

### Teste de acesso às fontes (Fase 0)

1. No Databricks, importe `etl/notebooks/00_teste_acesso_fontes.py` (Workspace > Import, ou conectando este repositório em Git folders).
2. Rode todas as células com o compute serverless.
3. A última célula lista as fontes sem acesso. Para essas, o ETL usa o plano B: baixar o arquivo fora do Databricks e enviá-lo para um Volume do Unity Catalog.

**Resultado em 06/12/2026 (Databricks Free Edition):** nenhuma das 7 fontes acessível a partir do compute serverless, todas com falha de DNS. O ETL usa o plano B; ver [D-009](docs/decisoes.md#d-009--download-fora-do-databricks-e-ingestão-por-volume).

## Fontes de dados

| Dado | Fonte | Fonte no coletor |
| --- | --- | --- |
| CDI, Selic, IPCA | [SGS do Banco Central](https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados) (séries 12, 11 e 433) | `sgs` |
| Preços e taxas do Tesouro Direto | [Tesouro Transparente](https://www.tesourotransparente.gov.br/ckan/dataset/taxas-dos-titulos-ofertados-pelo-tesouro-direto) | `tesouro` |
| Segmento prudencial dos bancos (S1 a S5) | [IF.data do Banco Central](https://olinda.bcb.gov.br/olinda/servico/IFDATA/versao/v1/odata/) (cadastro) | `bcb_ifdata` |
| Cadastro de fundos (CVM 175) | [CVM: registro de fundos e classes](https://dados.cvm.gov.br/dados/FI/CAD/DADOS/) | `cvm_fi_cadastro` |
| Prazos de resgate, fundo de cotas | [CVM: extrato de informações](https://dados.cvm.gov.br/dados/FI/DOC/EXTRATO/DADOS/) | `cvm_fi_extrato` |
| Cota, patrimônio e cotistas diários | [CVM: informe diário](https://dados.cvm.gov.br/dados/FI/DOC/INF_DIARIO/DADOS/) (37 meses) | `cvm_fi_inf_diario` |
| FIIs: segmento, ISIN, composição do ativo | [CVM: informe mensal de FII](https://dados.cvm.gov.br/dados/FII/DOC/INF_MENSAL/DADOS/) | `cvm_fii_mensal` |
| FIIs: imóveis e inquilinos | [CVM: informe trimestral de FII](https://dados.cvm.gov.br/dados/FII/DOC/INF_TRIMESTRAL/DADOS/) | `cvm_fii_trimestral` |
| Companhias: setor | [CVM: cadastro de companhias abertas](https://dados.cvm.gov.br/dados/CIA_ABERTA/CAD/DADOS/) | `cvm_cia_cadastro` |
| Ações: tickers e segmento de listagem | [CVM: formulário cadastral (FCA)](https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/FCA/DADOS/) | `cvm_cia_fca` |
| Ações: lucro, patrimônio, ações em circulação | [CVM: demonstrações financeiras (DFP)](https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/) | `cvm_cia_dfp` |
| Cotações e proventos de ações e FIIs; Ibovespa; IFIX (proxy XFIX11) | Yahoo Finance (API de gráficos, 5 anos) | `cotacoes` |
| Regras, parâmetros, objetivos, apelidos de bancos, benchmarks | Arquivos curados em [etl/seeds](etl/seeds) | `seeds` |

## Modelo das tabelas

Catálogo `arko` no Unity Catalog, com tabelas Delta. Cada camada é recriada por inteiro a cada execução (idempotente), exceto `ops.dq_resultados`, que acumula o histórico das checagens. Cada tabela tem um comentário no Unity Catalog descrevendo o conteúdo.

**Bronze:** os arquivos brutos ficam no Volume `bronze.landing`, em `<fonte>/<coleta_id>/`, com um `manifesto.json` por coleta (URL, tamanho, SHA-256), lido para `bronze.coleta_manifesto`. Os zips são extraídos para o Volume `bronze.extraido`. Cada fonte vira uma ou mais tabelas `bronze.*` com todos os campos como texto, mais o id da coleta e o arquivo de origem.

**Config** (dos seeds):

| Tabela | Conteúdo |
| --- | --- |
| `config.regras` | Regras da filosofia em JSON Logic ([D-014](docs/decisoes.md#d-014--regras-como-dado-formato)) |
| `config.parametros` | Limites usados pelas regras e pelo ETL |
| `config.objetivos` | Objetivos na ordem de alocação |
| `config.emissores_apelidos` | Nomes populares de bancos → CNPJ base |
| `config.benchmarks` | Benchmark do gráfico por classe |
| `config.indices_referencia`, `config.series_sgs`, `config.titulos_publicos_tipos` | Referências das fontes |

**Silver e gold:**

| Domínio | Silver | Gold (consultado pela aplicação) |
| --- | --- | --- |
| Benchmarks e Tesouro | `sgs_serie`, `tesouro_preco_taxa` | `fato_benchmark` (índice × data, com `indice_acumulado`), `dim_titulo_publico`, `fato_titulo_preco` |
| Instituições financeiras | `instituicao_financeira` | `dim_instituicao_financeira` (CNPJ base, segmento S1–S5, apelidos), `emissor_apelido` |
| Fundos | `fundo_classe`, `fundo_extrato`, `fundo_cota_diaria` | `dim_fundo` (classificação, fundo de fundos, `dias_resgate`, `anos_historico`, segmento do administrador), `fato_fundo_cota_mensal` |
| FIIs | `fii_mensal`, `fii_imovel`, `fii_inquilino` | `dim_fii` (ticker, tipo, `n_imoveis`, `n_ufs`, `pct_maior_inquilino`, cotistas, PL) |
| Ações | `companhia`, `acao_listada`, `dfp_indicador`, `capital_social` | `dim_acao` (setor, segmento de listagem, ROE, P/L, valor de mercado, `lucro_positivo`) |
| Cotações | `cotacao_diaria`, `provento`, `ativo_negociado` | `fato_cotacao` (com `indice_retorno_total`), `fato_provento` |
| Rentabilidade | — | `serie_mensal` (ativo e benchmark no fim de cada mês, 37 meses), `rentabilidade_janela` (12/24/36 meses e % do benchmark), `dy_12m` |

Rentabilidade entre duas datas: `índice(fim) / índice(início) - 1`, onde o índice é `indice_acumulado` (benchmarks do SGS), `indice_retorno_total` (ações, FIIs, Ibovespa, IFIX), a cota (fundos) ou o PU (Tesouro).

As checagens de qualidade e a regra que decide quando o Job falha estão em [D-012](docs/decisoes.md#d-012--severidade-das-checagens-de-qualidade).

## Decisões

As decisões tomadas onde o enunciado não define estão em [docs/decisoes.md](docs/decisoes.md).

## Seções a completar

O enunciado pede estas seções no README final. Cada uma é preenchida na fase indicada.

- **Arquitetura:** Fase 4.
- **Como uma regra é avaliada:** Fase 3 (o formato das regras já está em [D-014](docs/decisoes.md#d-014--regras-como-dado-formato)).
- **O que ficou de fora:** Fase 8.
