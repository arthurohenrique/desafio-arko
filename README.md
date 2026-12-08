# Recomendador de Ativos

Plataforma web que recebe um ativo digitado em texto livre (ex.: `CDB Banco Inter 110% CDI liquidez diária`, `Tesouro IPCA+ 2035`, `HGLG11`) e responde se ele é recomendado, aplicando a filosofia de investimento da casa às características do ativo. Todos os dados exibidos são lidos do Databricks em tempo de execução.

**Plataforma:** https://desafio-arko.vercel.app (aberta, sem login)

> **Status:** Fases 0 a 7 concluídas. 114 testes unitários (motor de regras, busca, logos, URL, limite) e 70 testes de ponta a ponta e de acessibilidade, com dados reais do Databricks, passam. A auditoria grava no Supabase. Falta a Fase 8: vídeo e apresentação.

## Arquitetura

```
                Navegador
                    │  POST /api/analisar { "texto": "CDB Banco Inter 110% CDI liquidez diária" }
                    ▼
┌─────────────────────────── Next.js na Vercel (servidor) ───────────────────────────┐
│ 1. parser (lib/engine)     texto → tipo, taxa, indexador, vencimento, ticker, nome │
│ 2. resolvedor (lib/dados)  consulta o gold do ativo ─────────────┐                 │
│    + config.regras/parametros/objetivos (60 s em memória) ───────┤                 │
│ 3. motor de regras         características + regras → veredito   │ SQL Statement   │
│ 4. apresentação            fundamentos, gráfico, DY ─────────────┤ API (consultas  │
│ 5. auditoria               texto, veredito, regras → Supabase    │ parametrizadas) │
└──────────────────────────────────────────────────────────────────┼─────────────────┘
                                                                   ▼
                    Databricks: SQL Warehouse serverless → Unity Catalog `arko`
                    config.* · gold.* (Delta), alimentado pelo ETL (Job + coletor)
```

- **Dados em tempo de execução:** cada análise consulta o Databricks na hora, pela SQL Statement API. Só as regras, os parâmetros e os objetivos ficam até 60 segundos em memória, para não repetir a mesma leitura a cada consulta. Uma mudança de parâmetro no Databricks vale em até 1 minuto.
- **Supabase:** guarda só a auditoria (o texto digitado, o que foi identificado e o veredito); a plataforma não tem login. Nenhum dado de ativo é copiado para lá ([D-001](docs/decisoes.md#d-001--papel-do-supabase-só-login-e-auditoria)).
- **Rotas:**
  - `POST /api/analisar`: a análise completa.
  - `GET /api/warmup`: acorda o SQL Warehouse, que leva cerca de 7 s a frio.
  - `GET /api/estado`: diz se o SQL Warehouse está ligado, sem ligá-lo; a tela mostra a espera completa só com o banco frio.
  - `GET /api/health`: a aplicação está no ar.

### Busca do ativo

| Entrada | Como é encontrada |
| --- | --- |
| Ticker (`HGLG11`, `PETR4`) | `gold.dim_fii` ou `gold.dim_acao`, pelo ticker |
| Nome de empresa ou FII sem ticker (`Petrobras`, `ação Vale`, `FII Kinea Rendimentos`) | nome normalizado em `dim_acao`/`dim_fii`, com casamento aproximado; "ação" ou "FII" no texto restringe a busca; entre ações, a ON |
| CNPJ de fundo | `gold.dim_fundo`, pelo CNPJ |
| Nome de fundo (`fundo XP Crédito Privado`, ou o nome completo) | casamento aproximado no nome, só fundos abertos ao público; o nome completo igual vem primeiro, depois os que casam mais palavras exatas, os que informam o prazo de resgate e o maior. A resposta avisa quantos foram encontrados |
| Emissor de CDB/LCI/LCA | apelido em `gold.emissor_apelido` (ex.: "itau", "banco do brasil"); senão, o nome precisa abrir o nome da instituição no IF.data ("inter" → "BANCO INTER S.A."); por último, aproximado ("bradeco" → Bradesco) |
| Tesouro | tipo + ano do nome em `gold.dim_titulo_publico`; sem o ano, a resposta lista os anos à venda |
| Debênture, CRI, CRA | nome da empresa em `gold.dim_acao` (valor de mercado), com casamento aproximado |

**Erros de digitação, acentos e letras faltando** ([D-025](docs/decisoes.md#d-025--busca-tolerante-a-erro)):
- **Nomes** (empresas, FIIs, fundos, emissores): cada palavra digitada casa com o nome se for igual (3 pontos), se for o começo de uma palavra do nome, com letras faltando no fim (2), ou se diferir em até 1 letra (5 a 7 letras) ou 2 (8 ou mais) (1); vence a maior pontuação. Acentos e maiúsculas não importam. Funções do próprio SQL do Databricks (`levenshtein`, `startswith`).
- **Palavras de tipo** (tesouro, debênture, imobiliário, liquidez, vencimento…): corrigidas no parser com até 1 erro ("tesoro" → "tesouro").
- **Resposta honesta:** quando o nome não casou exato, a resposta diz como entendeu ("Não achei "petrobas" exatamente; entendi como PETROBRAS (PETR3)"); correções de tipo também são avisadas. Sem candidato próximo, a resposta continua sendo "não encontrei".

### Design system

Baseado no [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines), adaptado para web ([D-006](docs/decisoes.md#d-006--layout-baseado-no-apple-hig-adaptado-para-web)). A vitrine fica em `/design`.

- **Cores semânticas** ([globals.css](web/app/globals.css)): os equivalentes de `label`, `secondaryLabel`, `systemGroupedBackground`, `separator` e `fill`, com versão clara e escura pelo `prefers-color-scheme`.
  - No modo claro, o azul de destaque e as cores dos vereditos (verde, laranja, vermelho) são mais escuros que as variantes de contraste aumentado do HIG: o texto de 12 px sobre o fundo suave dos selos precisa de pelo menos 4,5:1, o que o axe confere nos testes.
  - O `secondaryLabel` ficou um pouco mais escuro que o do HIG (opacidade 0,72 em vez de 0,6) pelo mesmo motivo.
- **Tipografia:** escala do Dynamic Type do iOS no tamanho padrão (Large Title 34, Title 1 28 … Caption 2 11), em `rem`, para acompanhar o zoom do navegador. Usa a fonte do sistema, que é a SF nos aparelhos Apple.
- **Estrutura:** uma barra fina no topo, com Voltar e Avançar (chevrons sem borda, como na barra de ferramentas do Safari, desabilitados quando não há para onde ir), o ícone e o nome do app e o link para a Auditoria, e o conteúdo numa coluna central. A análise é a única tarefa principal, então ocupa a tela; a Auditoria é uma consulta de apoio. O material translúcido fica só na barra e vira opaco com `prefers-reduced-transparency`.
- **Componentes** ([web/components/ui](web/components/ui)):
  - campo de busca;
  - lista agrupada com separadores recuados;
  - controle segmentado (`radiogroup`, setas do teclado);
  - selo de veredito (ícone + cor + texto; a cor nunca é o único sinal);
  - botões preenchido, tingido e simples;
  - avisos, esqueleto de carregamento e estado vazio.
- **Acessibilidade:**
  - alvos de toque de 44 px (36 px no controle segmentado);
  - foco visível;
  - link "pular para o conteúdo";
  - `aria-current` na navegação;
  - sem animações com `prefers-reduced-motion`.

### Gráfico

Fundos, Tesouro, FIIs e ações usam `gold.serie_mensal` e `gold.rentabilidade_janela`, com o benchmark de `config.benchmarks`. CDB, LCI, LCA e debêntures não têm histórico público. Para eles, o gráfico é uma **simulação** da taxa digitada sobre o histórico real do CDI ou do IPCA, marcada como simulada na tela.

- **Um eixo só:** ativo e benchmark partem de 0% no início da janela (12, 24 ou 36 meses), então a comparação é direta, sem eixo duplo.
- **Cores:** o ativo usa a cor de destaque e o benchmark, cinza (ênfase no que foi pesquisado). Validadas para daltonismo e contraste no claro e no escuro ([D-021](docs/decisoes.md#d-021--telas-e-gráfico)).
- **Nunca só pela cor:** legenda com nome e valor da janela, valor no fim de cada linha e tabela mês a mês.
- **Leitura:** cruz que acompanha o mouse ou o toque; com o teclado, as setas andam mês a mês e o leitor de tela anuncia os valores.

### Telas

| Tela | O que mostra | De onde lê |
| --- | --- | --- |
| Analisar | Exemplos em cards: os do enunciado e, com rolagem infinita, títulos, FIIs, ações e fundos reais da base ([D-023](docs/decisoes.md#d-023--exemplos-com-rolagem-infinita)). Ao digitar, os cards se filtram pelos ativos da base que casam com o texto; o Enter analisa direto texto com características ou nome exato e, com nome só parecido, espera a escolha de um card ([D-026](docs/decisoes.md#d-026--cards-filtrados-ao-digitar-e-regra-do-enter)). Busca em texto livre, veredito, objetivo, regras que decidiram (com a alternativa), outras regras avaliadas, fundamentos, DY de 12 meses e gráfico. As tabelas do Databricks lidas em cada análise não aparecem na tela; seguem no campo `fontes` da resposta de `POST /api/analisar`. O endereço fica sempre limpo (só o domínio): a consulta vai no estado do histórico da aba, e Voltar, Avançar e recarregar reabrem a análise. Para abrir uma análise de fora (auditoria), usa-se `/?q=...`, que a tela troca por `/` na hora ([web/lib/url.ts](web/lib/url.ts)) | `POST /api/analisar` e `GET /api/exemplos` (Databricks) |
| Auditoria | As últimas 100 análises, com veredito, regras decisivas e tempo de resposta; um toque refaz a análise | Supabase, tabela `consultas` |

## Estrutura do repositório

```
/web          Aplicação Next.js (interface e rotas de servidor)
  /lib/engine Motor de regras: parser, características, avaliador (sem I/O) e testes
/etl          ETL no Databricks
  executar.py     Roda o ETL completo com um comando
  coleta.py       Baixa as fontes e envia para o Volume (roda fora do Databricks)
  databricks.yml  Asset Bundle: notebooks e Job
  /notebooks  Notebooks PySpark (config → bronze → silver → gold → qualidade)
  /seeds      Arquivos curados versionados: regras, parâmetros, objetivos, apelidos de bancos, referências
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
| Auditoria | Supabase (não guarda dados de ativos; ver [D-001](docs/decisoes.md#d-001--papel-do-supabase-só-login-e-auditoria)) |
| Interpretação da entrada | Regex e tabelas de referência, sem LLM ([D-002](docs/decisoes.md#d-002--sem-llm)) |

## Plano de execução

| Fase | Entrega | Status |
| --- | --- | --- |
| 0 | Setup: repositório, app base, teste de acesso às fontes no Databricks | concluída |
| 1 | Databricks: catálogo, camadas, SGS e Tesouro, checagens de qualidade | concluída |
| 2 | Databricks: emissores, fundos da CVM, ações e FIIs, regras e parâmetros | concluída |
| 3 | Motor de regras em TypeScript, com testes | concluída |
| 4 | Backend Next.js lendo do Databricks | concluída |
| 5 | Design system baseado no Apple HIG | concluída |
| 6 | Telas: análise e auditoria | concluída (sem login: a plataforma é aberta) |
| 7 | Robustez: testes e2e, acessibilidade, limite de requisições | concluída |
| 8 | Entrega: README final, vídeo, apresentação | README concluído; vídeo e apresentação pendentes |

## Como rodar

### Aplicação web

```bash
cd web
pnpm install
cp .env.example .env.local   # preencha as variáveis
pnpm dev
```

Variáveis (ver [web/.env.example](web/.env.example)):
- **Databricks:** `DATABRICKS_HOST`, `DATABRICKS_WAREHOUSE_ID`, `DATABRICKS_CATALOG` e `DATABRICKS_TOKEN`. Em desenvolvimento, o token pode ser trocado por `DATABRICKS_CONFIG_PROFILE`, o perfil do Databricks CLI já autenticado.
- **Supabase (auditoria):** `SUPABASE_URL` e `SUPABASE_SECRET_KEY`. Sem elas, a análise funciona e a auditoria fica desligada. A tabela é criada por [web/supabase/migrations](web/supabase/migrations).
- **Limite de requisições (opcional):** `LIMITE_ANALISES_POR_MINUTO`, por IP (padrão 20). Acima disso, a API responde 429 com `Retry-After` ([D-022](docs/decisoes.md#d-022--robustez-limite-de-requisições-e-testes-de-ponta-a-ponta)).

Teste rápido:

```bash
curl -s localhost:3000/api/warmup
curl -s -X POST localhost:3000/api/analisar -H "Content-Type: application/json" -d '{"texto":"HGLG11"}'
```

Testes do motor de regras e do limite de requisições (não precisam do Databricks: leem as regras dos seeds):

```bash
cd web
pnpm test        # Vitest
pnpm typecheck
pnpm lint
```

Testes de ponta a ponta e de acessibilidade (Playwright + axe), com dados reais do Databricks:

```bash
cd web
pnpm exec playwright install chromium   # uma vez
pnpm e2e                                # gera o build, sobe na porta 3100 e roda tudo
E2E_URL=https://<url-publicada> pnpm e2e # contra o ambiente publicado
```

| Arquivo | O que cobre |
| --- | --- |
| [e2e/analise.spec.ts](web/e2e/analise.spec.ts) | Rolagem infinita dos exemplos (carga e falha), os quatro exemplos do enunciado (veredito, objetivo, regra decisiva, fundamentos, DY, gráfico), ativo desconhecido, busca tolerante a erro, cards filtrados e regra do Enter, gráfico pelo teclado, URL e voltar, espera da análise com banco frio e quente, erro do Databricks com "tentar de novo", limite de requisições, validação da API |
| [e2e/paginas.spec.ts](web/e2e/paginas.spec.ts) | Auditoria; barra do topo, título, Voltar e Avançar; nenhuma tela com rolagem horizontal (desktop e celular) |
| [e2e/acessibilidade.spec.ts](web/e2e/acessibilidade.spec.ts) | axe (WCAG 2.1 AA) em todas as telas e em dois resultados completos, no claro e no escuro, com o conteúdo recolhido aberto |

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
| Rentabilidade | — | `serie_mensal` (ativo e benchmark no fim de cada mês, 40 meses), `rentabilidade_janela` (12/24/36 meses e % do benchmark), `dy_12m` |

Rentabilidade entre duas datas: `índice(fim) / índice(início) - 1`, onde o índice é `indice_acumulado` (benchmarks do SGS), `indice_retorno_total` (ações, FIIs, Ibovespa, IFIX), a cota (fundos) ou o PU (Tesouro).

As checagens de qualidade e a regra que decide quando o Job falha estão em [D-012](docs/decisoes.md#d-012--severidade-das-checagens-de-qualidade).

## Como uma regra é avaliada

O veredito sai só das regras de `config.regras` aplicadas às características do ativo. O código do motor ([web/lib/engine](web/lib/engine)) não conhece nenhum ativo: um teste ([sem-if-por-ativo.test.ts](web/lib/engine/__tests__/sem-if-por-ativo.test.ts)) falha se aparecer um ticker ou nome de banco, fundo ou empresa no código.

**1. Interpretar o texto** ([parser.ts](web/lib/engine/parser.ts)). Regex e um vocabulário de *tipos* de produto (CDB, LCI, Tesouro, fundo, COE...), sem LLM. O parser extrai:
- indexador e taxa (`110% CDI`, `IPCA + 6%`, `13% a.a.`);
- liquidez (`liquidez diária`, `D+30`);
- vencimento ou prazo (`2028`, `01/2029`, `3 anos`);
- ticker e CNPJ;
- o que sobra como nome candidato do emissor ou do fundo.

**2. Buscar os dados** ([lib/dados/resolver.ts](web/lib/dados/resolver.ts)). Com o ticker, o CNPJ ou o nome candidato, a aplicação consulta o gold no Databricks: segmento do banco, dados do fundo, do FII ou da ação, vencimento real do título.

**3. Montar as características** ([caracteristicas.ts](web/lib/engine/caracteristicas.ts)). Junta o texto e os dados nas variáveis que as regras usam: `emissor.segmento`, `prazo_anos`, `taxa.equivalente_bruto_pct_cdi`, `fundo.dias_resgate`, `fii.n_ufs`, `acao.roe` etc. Isentos de IR ganham o equivalente bruto pela tabela regressiva de `config.parametros`.

**4. Avaliar as regras** ([avaliador.ts](web/lib/engine/avaliador.ts)). Para cada regra cuja lista `classes` inclui a classe do ativo:
   1. Falta uma característica de `requer`? Com `se_faltar_dado = reprova`, a regra é violada (na dúvida, reprova); com `ignora`, ela fica de fora.
   2. `aplica_se` (JSON Logic) é falso? A regra não se aplica.
   3. Senão, `passa` (JSON Logic) decide: atende ou viola.

**5. Decidir o veredito:**

| Situação | Veredito |
| --- | --- |
| Alguma regra `veta` violada | **Não recomenda**, com as alternativas das regras violadas |
| Nenhuma regra `objetivo` atendida | **Não recomenda**: o ativo não serve a nenhum objetivo |
| Alguma regra `condiciona` violada | **Recomenda com condição** |
| Senão | **Recomenda** |

O objetivo é o primeiro na ordem de alocação (`config.objetivos`) entre as regras `objetivo` atendidas. A resposta lista todas as regras avaliadas, com nome, seção da filosofia, resultado e a mensagem já preenchida com os valores do ativo.

**Exemplo: `CDB Banco Itaú 100% CDI liquidez diária`**

| Passo | Resultado |
| --- | --- |
| Texto | `RF_BANCARIA`, CDB, CDI, 100% do CDI, liquidez 0 dias, emissor candidato "itau" |
| Busca | apelido "itau" → Itaú Unibanco, segmento **S1** |
| `4.2 Poupança e "rende fácil" são proibidos` (veta) | atende |
| `4.3 O FGC não é carta branca` (veta): `emissor.segmento in param.segmentos_banco_grande` | S1 ∈ [S1, S2] → **atende** |
| `4.3 Pós-fixado rende pelo menos o CDI` (condiciona): `equivalente_bruto >= 100` | 100 ≥ 100 → atende |
| `4.2 Liquidez diária serve à reserva` (condiciona) | **viola**: vira a condição |
| `Reserva: CDB de liquidez diária de banco grande` (objetivo) | **atende** → objetivo Reserva de emergência |
| Veredito | **Recomenda com condição: reserva de emergência** |

Os testes ([web/lib/engine/__tests__](web/lib/engine/__tests__)) cobrem:
- os quatro exemplos do enunciado;
- mais de 40 ativos com nomes inventados, de todas as classes;
- uma propriedade: 60 CDBs aleatórios seguem só o segmento do banco.

## Logos dos ativos

Cards, análise e auditoria mostram o logo do ativo quando a base permite associar um. Os arquivos ficam guardados no projeto (pré-armazenados), e a associação é calculada a partir dos dados do Databricks, sem nada escrito por ativo ([D-024](docs/decisoes.md#d-024--logos-dos-ativos)).

**Como o logo é escolhido** ([web/lib/logos](web/lib/logos)):

1. **Ticker** (ações e FIIs): `public/logos/ticker/<TICKER>.svg`, se existir.
2. **Marca pelo nome**, na ordem: gestora, administrador, nome do fundo, título público, emissor de CDB/LCI, empresa e, por fim, o texto digitado. As marcas e os padrões de nome estão em [marcas.json](web/lib/logos/marcas.json). Uma marca usa o ícone do próprio ticker na bolsa (ex.: Bradesco → BBDC4, Kinea → KNCR11) ou um arquivo em `public/logos`.
3. **Gestora com logo descoberto pelos FIIs dela**: quando dois ou mais FIIs da mesma gestora têm o mesmo ícone, ele é o logo da gestora e vale para os outros FIIs e fundos dela ([gestoras.json](web/lib/logos/gestoras.json), gerado pelo script).
4. Sem ticker nem marca conhecida: ícone da classe. Nenhum logo é inventado. O administrador não entra: ele presta serviço ao fundo, a marca é da gestora.

**Cobertura** (dezembro de 2026): 90% das ações com cotação, 61% dos FIIs com cotação, 52% dos fundos abertos (86% do patrimônio).

**Atualizar os logos** (depois de um ETL que traga tickers novos):

```bash
cd web
node scripts/logos.mjs          # baixa só os tickers novos; --todos baixa de novo
```

O script lista os tickers de `gold.dim_acao` e `gold.dim_fii`, baixa cada ícone, recusa arquivo que não seja SVG simples (script, atributo de evento, `foreignObject`, link externo, mais de 60 KB) e regrava [tickers.json](web/lib/logos/tickers.json). Os tickers sem logo na fonte ficam em `sem-logo.json` e não são tentados de novo.

**Fontes:**

| Arquivos | Origem | Licença |
| --- | --- | --- |
| `ticker/*.svg` (ações, FIIs, BDRs e bancos listados) | [icons.brapi.dev](https://brapi.dev), API pública brasileira, não oficial | Não declarada pela fonte |
| `petrobras`, `inter`, `xp`, `tesouro-nacional`, `sicredi`, `sicoob`, `c6`, `bv`, `agibank`, `spx`, `bnp`, `brookfield` | [Wikimedia Commons](https://commons.wikimedia.org) | Domínio público (logotipos simples) |
| `patria`, `safra`, `daycoval`, `opportunity`, `arx`, `mapfre`, `sparta`, `atmos` | Sites oficiais das empresas | Marca da empresa |
| `public/marca/arko.png`, `app/icon.png`, `app/apple-icon.png` (favicon e ícone da barra do topo) | Favicon de [arkoconsultoria.com](https://arkoconsultoria.com/) | Marca da Arko |

Todos são marcas registradas das empresas, usadas só para identificar o ativo. Onde a parte monocromática de um logotipo sumiria num dos temas, há uma versão `-escuro` (ou `-claro`) com essa parte invertida, como as marcas usam sobre fundo escuro.

## Decisões

As decisões tomadas onde o enunciado não define estão em [docs/decisoes.md](docs/decisoes.md).

## O que ficou de fora

**Da filosofia (seção 4)**

- **Regras de carteira:** 70% renda fixa e 30% renda variável (4.1), 40% pós, 40% IPCA+ e 20% pré (4.3) e "a carteira nunca tem menos de 50% em tijolo" (4.5) são regras sobre a carteira inteira. A plataforma avalia um ativo por vez e não conhece a carteira do cliente, então essas proporções não viram veto: o FII de papel ou híbrido sai "recomenda com condição" lembrando o limite de 50% em tijolo ([D-018](docs/decisoes.md)).
- **Previdência e dólar** (4.1, itens 4 e 5): não são classes analisadas; a ordem de alocação aparece como objetivo e "nenhum objetivo" quando o ativo não cabe em nenhum dos outros.
- **"Quem está começando fica só em renda fixa"** (4.1): depende do cliente, que a plataforma não conhece; não entra na análise. **"O título é levado até o vencimento"** (4.3) aparece como texto na resposta do varal de vencimentos, não como regra que decide.
- **Ações:** os três filtros (qualidade do ativo → gestão → preço) usam o que a base pública tem: lucro nos últimos exercícios e ROE (DFP da CVM), segmento de listagem com governança diferenciada e P/L. Não há análise qualitativa de gestão além da governança.

**Dos dados**

- **CDB, LCI, LCA e debêntures** não têm base pública: as características saem do texto digitado e o emissor é cruzado com o IF.data (bancos) ou com as companhias abertas (debêntures), como o enunciado permite. O gráfico desses produtos é uma **simulação** da taxa digitada sobre o CDI e o IPCA reais, marcada como simulação na tela.
- **IFIX:** sem fonte pública gratuita do índice; o benchmark dos FIIs é o ETF XFIX11, que replica o IFIX ([D-007](docs/decisoes.md)).
- **Cotações de ações e FIIs** vêm da API de gráficos do Yahoo Finance (5 anos), não de uma fonte oficial da B3; ativos sem cotação ficam fora dos exemplos e da busca por nome.
- **Fiagros** só são reconhecidos como "agro" pelo cadastro de fundos da CVM; um Fiagro fora desse cadastro seria classificado pela composição da carteira.

**Da plataforma**

- **Login:** não implementado. A plataforma é aberta (o enunciado só pede usuário de teste "se ela pedir login"), então não há usuário de teste.
- **Auditoria** (diferencial): grava e lista as consultas no Supabase quando `SUPABASE_URL` e `SUPABASE_SECRET_KEY` estão configurados; sem eles, a tela explica que está desligada e a análise segue normalmente.
- **Endereço da análise:** a URL fica só no domínio (a consulta vai no histórico da aba, [web/lib/url.ts](web/lib/url.ts)); dá para voltar, avançar e recarregar, mas não para compartilhar o link de uma análise.
- **Limite de requisições** em memória, por instância do servidor ([D-022](docs/decisoes.md)); um limite global pediria um Redis.
- **Busca:** palavras de até 4 letras com erro de digitação ("cbd") não são corrigidas, para não trocar um nome curto por outro ([D-025](docs/decisoes.md)).
- **Logos** dos ativos: parte vem de uma fonte não oficial (icons.brapi.dev); marcas sem logo em fonte aberta ficam com o ícone da classe ([D-024](docs/decisoes.md)). São só apresentação: nenhum dado mostrado sai desses arquivos.
