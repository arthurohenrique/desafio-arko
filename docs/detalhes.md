# Detalhes técnicos

Complemento do [README](../README.md): como a busca encontra o ativo, o design system, o gráfico, as telas, os testes, os logos e o histórico das fases.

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
/docs         Detalhes técnicos, registro de decisões e imagens
```

## Rotas da API

- `POST /api/analisar`: a análise completa.
- `GET /api/warmup`: acorda o SQL Warehouse, que leva cerca de 7 s a frio.
- `GET /api/estado`: diz se o SQL Warehouse está ligado, sem ligá-lo; a tela mostra a espera completa só com o banco frio.
- `GET /api/health`: a aplicação está no ar.

## Busca do ativo

| Entrada | Como é encontrada |
| --- | --- |
| Ticker (`HGLG11`, `PETR4`) | `gold.dim_fii` ou `gold.dim_acao`, pelo ticker |
| Nome de empresa ou FII sem ticker (`Petrobras`, `ação Vale`, `FII Kinea Rendimentos`) | nome normalizado em `dim_acao`/`dim_fii`, com casamento aproximado; "ação" ou "FII" no texto restringe a busca; entre ações, a ON |
| CNPJ de fundo | `gold.dim_fundo`, pelo CNPJ |
| Nome de fundo (`fundo XP Crédito Privado`, ou o nome completo) | casamento aproximado no nome, só fundos abertos ao público; o nome completo igual vem primeiro, depois os que casam mais palavras exatas, os que informam o prazo de resgate e o maior. A resposta avisa quantos foram encontrados |
| Emissor de CDB/LCI/LCA | apelido em `gold.emissor_apelido` (ex.: "itau", "banco do brasil"); senão, o nome precisa abrir o nome da instituição no IF.data ("inter" → "BANCO INTER S.A."); por último, aproximado ("bradeco" → Bradesco) |
| Tesouro | tipo + ano do nome em `gold.dim_titulo_publico`; sem o ano, a resposta lista os anos à venda |
| Debênture, CRI, CRA | nome da empresa em `gold.dim_acao` (valor de mercado), com casamento aproximado |

**Erros de digitação, acentos e letras faltando** ([D-025](decisoes.md#d-025--busca-tolerante-a-erro)):
- **Nomes** (empresas, FIIs, fundos, emissores): cada palavra digitada casa com o nome se for igual (3 pontos), se for o começo de uma palavra do nome, com letras faltando no fim (2), ou se diferir em até 1 letra (5 a 7 letras) ou 2 (8 ou mais) (1); vence a maior pontuação. Acentos e maiúsculas não importam. Funções do próprio SQL do Databricks (`levenshtein`, `startswith`).
- **Palavras de tipo** (tesouro, debênture, imobiliário, liquidez, vencimento…): corrigidas no parser com até 1 erro ("tesoro" → "tesouro").
- **Resposta honesta:** quando o nome não casou exato, a resposta diz como entendeu ("Não achei "petrobas" exatamente; entendi como PETROBRAS (PETR3)"); correções de tipo também são avisadas. Sem candidato próximo, a resposta continua sendo "não encontrei".

## Design system

Baseado no [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines), adaptado para web ([D-006](decisoes.md#d-006--layout-baseado-no-apple-hig-adaptado-para-web)). A vitrine fica em `/design`.

- **Cores semânticas** ([globals.css](../web/app/globals.css)): os equivalentes de `label`, `secondaryLabel`, `systemGroupedBackground`, `separator` e `fill`, com versão clara e escura pelo `prefers-color-scheme`.
  - No modo claro, o azul de destaque e as cores dos vereditos (verde, laranja, vermelho) são mais escuros que as variantes de contraste aumentado do HIG: o texto de 12 px sobre o fundo suave dos selos precisa de pelo menos 4,5:1, o que o axe confere nos testes.
  - O `secondaryLabel` ficou um pouco mais escuro que o do HIG (opacidade 0,72 em vez de 0,6) pelo mesmo motivo.
- **Tipografia:** escala do Dynamic Type do iOS no tamanho padrão (Large Title 34, Title 1 28 … Caption 2 11), em `rem`, para acompanhar o zoom do navegador. Usa a fonte do sistema, que é a SF nos aparelhos Apple.
- **Estrutura:** uma barra fina no topo, com Voltar e Avançar (chevrons sem borda, como na barra de ferramentas do Safari, desabilitados quando não há para onde ir), o ícone e o nome do app e o link para a Auditoria, e o conteúdo numa coluna central. A análise é a única tarefa principal, então ocupa a tela; a Auditoria é uma consulta de apoio. O material translúcido fica só na barra e vira opaco com `prefers-reduced-transparency`.
- **Componentes** ([web/components/ui](../web/components/ui)):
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

## Gráfico

Fundos, Tesouro, FIIs e ações usam `gold.serie_mensal` e `gold.rentabilidade_janela`, com o benchmark de `config.benchmarks`. CDB, LCI, LCA e debêntures não têm histórico público. Para eles, o gráfico é uma **simulação** da taxa digitada sobre o histórico real do CDI ou do IPCA, marcada como simulada na tela.

- **Um eixo só:** ativo e benchmark partem de 0% no início da janela (12, 24 ou 36 meses), então a comparação é direta, sem eixo duplo.
- **Cores:** o ativo usa a cor de destaque e o benchmark, cinza (ênfase no que foi pesquisado). Validadas para daltonismo e contraste no claro e no escuro ([D-021](decisoes.md#d-021--telas-e-gráfico)).
- **Nunca só pela cor:** legenda com nome e valor da janela, valor no fim de cada linha e tabela mês a mês.
- **Leitura:** cruz que acompanha o mouse ou o toque; com o teclado, as setas andam mês a mês e o leitor de tela anuncia os valores.

## Telas

| Tela | O que mostra | De onde lê |
| --- | --- | --- |
| Analisar | Exemplos em cards: os do enunciado e, com rolagem infinita, títulos, FIIs, ações e fundos reais da base ([D-023](decisoes.md#d-023--exemplos-com-rolagem-infinita)). Ao digitar, os cards se filtram pelos ativos da base que casam com o texto; o Enter analisa direto texto com características ou nome exato e, com nome só parecido, espera a escolha de um card ([D-026](decisoes.md#d-026--cards-filtrados-ao-digitar-e-regra-do-enter)). Busca em texto livre, veredito, objetivo, regras que decidiram (com a alternativa), outras regras avaliadas, fundamentos, DY de 12 meses e gráfico. As tabelas do Databricks lidas em cada análise não aparecem na tela; seguem no campo `fontes` da resposta de `POST /api/analisar`. O endereço fica sempre limpo (só o domínio): a consulta vai no estado do histórico da aba, e Voltar, Avançar e recarregar reabrem a análise. Para abrir uma análise de fora (auditoria), usa-se `/?q=...`, que a tela troca por `/` na hora ([web/lib/url.ts](../web/lib/url.ts)) | `POST /api/analisar` e `GET /api/exemplos` (Databricks) |
| Auditoria | As últimas 100 análises, com veredito, regras decisivas e tempo de resposta; um toque refaz a análise | Supabase, tabela `consultas` |

## Testes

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
| [e2e/analise.spec.ts](../web/e2e/analise.spec.ts) | Rolagem infinita dos exemplos (carga e falha), os quatro exemplos do enunciado (veredito, objetivo, regra decisiva, fundamentos, DY, gráfico), ativo desconhecido, busca tolerante a erro, cards filtrados e regra do Enter, gráfico pelo teclado, URL e voltar, espera da análise com banco frio e quente, erro do Databricks com "tentar de novo", limite de requisições, validação da API |
| [e2e/paginas.spec.ts](../web/e2e/paginas.spec.ts) | Auditoria; barra do topo, título, Voltar e Avançar; nenhuma tela com rolagem horizontal (desktop e celular) |
| [e2e/acessibilidade.spec.ts](../web/e2e/acessibilidade.spec.ts) | axe (WCAG 2.1 AA) em todas as telas e em dois resultados completos, no claro e no escuro, com o conteúdo recolhido aberto |

## Teste de acesso às fontes (Fase 0)

1. No Databricks, importe `etl/notebooks/00_teste_acesso_fontes.py` (Workspace > Import, ou conectando este repositório em Git folders).
2. Rode todas as células com o compute serverless.
3. A última célula lista as fontes sem acesso. Para essas, o ETL usa o plano B: baixar o arquivo fora do Databricks e enviá-lo para um Volume do Unity Catalog.

**Resultado em 06/12/2026 (Databricks Free Edition):** nenhuma das 7 fontes acessível a partir do compute serverless, todas com falha de DNS. O ETL usa o plano B; ver [D-009](decisoes.md#d-009--download-fora-do-databricks-e-ingestão-por-volume).

## Logos dos ativos

Cards, análise e auditoria mostram o logo do ativo quando a base permite associar um. Os arquivos ficam guardados no projeto (pré-armazenados), e a associação é calculada a partir dos dados do Databricks, sem nada escrito por ativo ([D-024](decisoes.md#d-024--logos-dos-ativos)).

**Como o logo é escolhido** ([web/lib/logos](../web/lib/logos)):

1. **Ticker** (ações e FIIs): `public/logos/ticker/<TICKER>.svg`, se existir.
2. **Marca pelo nome**, na ordem: gestora, administrador, nome do fundo, título público, emissor de CDB/LCI, empresa e, por fim, o texto digitado. As marcas e os padrões de nome estão em [marcas.json](../web/lib/logos/marcas.json). Uma marca usa o ícone do próprio ticker na bolsa (ex.: Bradesco → BBDC4, Kinea → KNCR11) ou um arquivo em `public/logos`.
3. **Gestora com logo descoberto pelos FIIs dela**: quando dois ou mais FIIs da mesma gestora têm o mesmo ícone, ele é o logo da gestora e vale para os outros FIIs e fundos dela ([gestoras.json](../web/lib/logos/gestoras.json), gerado pelo script).
4. Sem ticker nem marca conhecida: ícone da classe. Nenhum logo é inventado. O administrador não entra: ele presta serviço ao fundo, a marca é da gestora.

**Cobertura** (dezembro de 2026): 90% das ações com cotação, 61% dos FIIs com cotação, 52% dos fundos abertos (86% do patrimônio).

**Atualizar os logos** (depois de um ETL que traga tickers novos):

```bash
cd web
node scripts/logos.mjs          # baixa só os tickers novos; --todos baixa de novo
```

O script lista os tickers de `gold.dim_acao` e `gold.dim_fii`, baixa cada ícone, recusa arquivo que não seja SVG simples (script, atributo de evento, `foreignObject`, link externo, mais de 60 KB) e regrava [tickers.json](../web/lib/logos/tickers.json). Os tickers sem logo na fonte ficam em `sem-logo.json` e não são tentados de novo.

**Fontes:**

| Arquivos | Origem | Licença |
| --- | --- | --- |
| `ticker/*.svg` (ações, FIIs, BDRs e bancos listados) | [icons.brapi.dev](https://brapi.dev), API pública brasileira, não oficial | Não declarada pela fonte |
| `petrobras`, `inter`, `xp`, `tesouro-nacional`, `sicredi`, `sicoob`, `c6`, `bv`, `agibank`, `spx`, `bnp`, `brookfield` | [Wikimedia Commons](https://commons.wikimedia.org) | Domínio público (logotipos simples) |
| `patria`, `safra`, `daycoval`, `opportunity`, `arx`, `mapfre`, `sparta`, `atmos` | Sites oficiais das empresas | Marca da empresa |
| `public/marca/arko.png`, `app/icon.png`, `app/apple-icon.png` (favicon e ícone da barra do topo) | Favicon de [arkoconsultoria.com](https://arkoconsultoria.com/) | Marca da Arko |

Todos são marcas registradas das empresas, usadas só para identificar o ativo. Onde a parte monocromática de um logotipo sumiria num dos temas, há uma versão `-escuro` (ou `-claro`) com essa parte invertida, como as marcas usam sobre fundo escuro.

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
| 8 | Entrega: README final, vídeo, apresentação | README e vídeo concluídos; apresentação pendente |
