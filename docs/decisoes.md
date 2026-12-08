# Registro de decisões

O enunciado pede: "Quando faltar informação, decida, siga em frente e registre a decisão no README." Este arquivo guarda cada decisão com o motivo. O README da raiz resume as principais e aponta para cá.

Status possíveis: **aceita** (em vigor), **proposta** (a confirmar numa fase futura), **substituída** (indica a que a substituiu).

---

## D-001 · Papel do Supabase: só login e auditoria

**Status:** aceita (Fase 0)

**Contexto:** o enunciado exige que todo dado exibido saia do Databricks em tempo de execução, e diz que "copiar os dados para outro banco ou para arquivos dentro da aplicação não vale".

**Decisão:** o Supabase guarda apenas:
- autenticação (usuário de teste);
- auditoria das consultas (entrada digitada, classe identificada, veredito, regras disparadas, tempo de resposta);
- histórico de buscas de cada usuário, para sugestões.

Nenhum dado de ativo, preço, cota, provento, emissor, regra ou parâmetro é gravado no Supabase. Esses dados ficam só no Databricks.

**Consequência:** o Supabase guarda só o que a aplicação gera (log e sessão), nunca uma cópia do que vem do Databricks.

## D-002 · Sem LLM

**Status:** aceita (Fase 0)

**Contexto:** o enunciado permite LLM para interpretar a entrada e redigir a resposta, mas proíbe que o veredito venha dele.

**Decisão:** nenhum LLM. A entrada é interpretada por regex e dicionários, e o ativo é resolvido por busca nas tabelas de referência do Databricks. O texto da resposta é montado a partir do campo `mensagem` de cada regra.

**Motivo:** resposta determinística e testável, sem custo de API, sem limite de requisições e sem risco de alucinação na demonstração ao vivo.

**Consequência:** frases muito fora do padrão podem não ser identificadas. Nesses casos a plataforma responde de forma honesta ("não identifiquei o ativo"), sem erro na tela.

## D-003 · Acesso ao Databricks pela SQL Statement API

**Status:** aceita (Fase 0)

**Decisão:** as rotas de servidor do Next.js consultam um SQL Warehouse pela SQL Statement API (REST), com consultas parametrizadas.

**Motivo:** funciona em funções serverless da Vercel sem driver nativo, e o enunciado cita a Statement API como opção válida.

## D-004 · Hospedagem na Vercel

**Status:** aceita (Fase 0)

**Decisão:** a aplicação Next.js roda na Vercel. O token do Databricks e a chave secreta do Supabase ficam só em variáveis de ambiente do servidor.

## D-005 · Fontes públicas

**Status:** aceita (Fase 0). O compute do Databricks não acessa nenhuma destas fontes; ver [D-009](#d-009--download-fora-do-databricks-e-ingestão-por-volume).

| Dado | Fonte |
| --- | --- |
| CDI, Selic, IPCA | SGS do Banco Central (séries 12, 11 e 433) |
| Segmentação dos bancos (S1 a S5) | IF.data do Banco Central (API OData Olinda) |
| Fundos | CVM: `cad_fi.csv` e `registro_fundo_classe.zip` (cadastro) e `inf_diario_fi_AAAAMM.zip` (informe diário) |
| Títulos públicos | Tesouro Transparente: preços e taxas históricas do Tesouro Direto |
| Ações e FIIs (cotações e proventos) | Yahoo Finance (tickers `.SA`), com brapi como alternativa |
| Cadastro de FIIs (tipo, imóveis, inquilinos, estados) | CVM: informes mensal e trimestral de FII (substituído; ver [D-015](#d-015--fiis-pelos-informes-da-cvm)) |

**Observação:** desde a Resolução CVM 175 o cadastro de fundos tem um layout novo (`registro_fundo_classe`). O ETL precisa tratar o layout antigo e o novo.

## D-006 · Layout baseado no Apple HIG, adaptado para web

**Status:** aceita (Fase 0)

**Contexto:** o layout segue o Apple Human Interface Guidelines. A fonte SF Pro e os SF Symbols têm licença restrita a apps das plataformas Apple.

**Decisão:**
- fonte pela pilha do sistema (`-apple-system, BlinkMacSystemFont, system-ui`, com Inter como alternativa), que exibe SF em aparelhos Apple sem embutir a fonte;
- ícones Lucide no lugar dos SF Symbols;
- tokens de cor semânticos, modo escuro, alvos de toque de 44 px e contraste mínimo de 4,5:1, como pede o HIG.

## D-007 · Proxy do IFIX

**Status:** aceita (Fase 2)

**Contexto:** não há série histórica gratuita e estável do IFIX. No Yahoo Finance, `IFIX.SA` responde sem dados e `^IFIX` não existe.

**Decisão:** o ETF XFIX11, que replica o IFIX, é o benchmark dos FIIs no gráfico, com a indicação "proxy" na tela. O símbolo fica no seed `indices_referencia.csv`; trocar de proxy não exige mexer em código. O Ibovespa vem de `^BVSP`.

**Consequência:** o XFIX11 começou a ser negociado em novembro de 2020, o que cobre a janela de 36 meses.

## D-008 · O que é "banco grande"

**Status:** aceita (Fase 2)

**Decisão:** instituição dos segmentos prudenciais S1 ou S2 do Banco Central, segundo o cadastro do IF.data. A lista de segmentos fica no parâmetro `segmentos_banco_grande`, então mudar o critério não exige mexer em código.

**Consequência observada nos dados (trimestre 2026-06):** S1 inclui Itaú Unibanco, Bradesco, Banco do Brasil, Caixa, Santander, BTG Pactual e Pan; S2 inclui XP, Nu Financeira (Nubank), Safra, BV, Sicoob e Sicredi. Banco Inter, C6, Daycoval, BMG e Agibank são S3 e **não** contam como banco grande. Exemplo: "CDB Banco Inter 110% CDI liquidez diária" não serve para a reserva pela regra 4.3 (FGC não é carta branca).

## D-009 · Download fora do Databricks e ingestão por Volume

**Status:** aceita (Fase 0)

**Contexto:** em 06/12/2026 o notebook `etl/notebooks/00_teste_acesso_fontes.py` rodou como Job no compute serverless do Databricks Free Edition. As 7 fontes falharam com o mesmo erro, `Temporary failure in name resolution`: o compute serverless do Free Edition não tem saída para a internet. A mesma verificação, feita fora do Databricks, teve sucesso nas 7 fontes.

**Decisão:** o ETL fica dividido em duas etapas.
1. **Coleta (fora do Databricks):** um script Python baixa os arquivos brutos das fontes públicas, sem transformar nada, e envia cada um para um Volume do Unity Catalog (`arko.bronze.landing`), em pastas por fonte e por data de coleta.
2. **Processamento (no Databricks):** os notebooks leem o Volume e gravam as camadas bronze → silver → gold em tabelas Delta.

Um único comando roda as duas etapas em sequência, para manter o ETL reprodutível do zero.

**Consequência:** a camada bronze guarda o arquivo exatamente como veio da fonte, com a URL e a data da coleta. Assim a origem de cada dado continua rastreável, mesmo com o download feito fora do Databricks.

## D-010 · Catálogo criado por SQL

**Status:** aceita (Fase 1)

**Contexto:** no Free Edition, a API de catálogos (`databricks catalogs create`) recusa a criação com "Metastore storage root URL does not exist". O comando SQL `CREATE CATALOG` funciona, porque usa o armazenamento padrão da conta.

**Decisão:** toda a infraestrutura (catálogo, schemas e Volume) é criada por SQL, pelo SQL Warehouse, a partir de [etl/sql/00_infra.sql](../etl/sql/00_infra.sql). Os comandos usam `IF NOT EXISTS`, então podem rodar a cada execução.

## D-011 · Histórico e janelas de coleta do SGS

**Status:** aceita (Fase 1)

**Decisão:** as séries do SGS são coletadas desde 01/01/2015, em janelas de 5 anos.

**Motivo:** o gráfico precisa de até 36 meses, e a regra de "histórico longo" dos fundos compara o fundo com o CDI em prazos maiores. Desde 2015 cobre com folga. A API do SGS aceita no máximo 10 anos por consulta em séries diárias (resposta: "O sistema aceita uma janela de consulta de, no máximo, 10 anos em séries de periodicidade diária"). Janelas de 5 anos ficam dentro do limite.

**Consequência:** a data de início de cada série fica no seed `series_sgs.csv`; mudar o histórico não exige mexer em código.

## D-012 · Severidade das checagens de qualidade

**Status:** aceita (Fase 1)

**Decisão:** cada checagem tem uma severidade.
- **falha:** para o Job. Usada quando o dado errado chegaria à tela: duplicidade na silver, buraco no histórico do CDI, da Selic ou do IPCA, taxa diária zerada, data inválida, tipo de título sem classificação, tabela gold vazia.
- **aviso:** fica registrado em `ops.dq_resultados` sem parar o Job. Usada quando o problema está na própria fonte e o ETL já o trata: preço do Tesouro nulo ou zerado (a linha fica fora do gold), dias sem preço no arquivo do Tesouro, salto de preço acima de 15% em um dia, dado desatualizado.

**Motivo:** o arquivo do Tesouro tem preços zerados e dias sem publicação desde 2004. Parar o Job por isso impediria qualquer carga; descartar a linha e registrar a contagem mantém o gold limpo e o problema visível.

## D-013 · Nome comercial do Renda+ e do Educa+

**Status:** aceita (Fase 1)

**Contexto:** no arquivo do Tesouro, o vencimento do Renda+ e do Educa+ é a data do último pagamento de renda, não o ano que aparece no nome do produto. Exemplo: o Renda+ 2030 vence em 15/12/2049 (20 anos de renda a partir de 2030), e o Educa+ 2030 vence em 15/12/2034 (5 anos de renda).

**Decisão:** o seed `titulos_publicos_tipos.csv` guarda o ajuste entre o ano de vencimento e o ano do nome (`-19` para Renda+, `-4` para Educa+, `0` para os demais). O nome de exibição usa o ano ajustado; a data de vencimento continua a original.

**Consequência:** as regras de vencimento (ex.: "2040 em diante fica de fora") devem usar a data de vencimento real, não o ano do nome. Isso entra no motor de regras (Fase 3).

## D-014 · Regras como dado: formato

**Status:** aceita (Fase 2)

**Decisão:** cada regra é uma linha de `config.regras` (seed `regras.json`), com:

| Campo | Uso |
| --- | --- |
| `classes` | Classes de ativo a que a regra se aplica (`RF_BANCARIA`, `TITULO_PUBLICO`, `FUNDO`, `FII`, `ACAO`, `CREDITO_PRIVADO`, `POUPANCA`, `COE`) |
| `aplica_se` | Condição extra em JSON Logic (ex.: só para indexador CDI) |
| `requer` | Características que precisam existir para avaliar a regra |
| `se_faltar_dado` | `reprova` (conservador: sem o dado, a regra falha) ou `ignora` (a regra não é avaliada) |
| `passa` | Condição em JSON Logic que o ativo precisa cumprir |
| `efeito` | O que acontece quando `passa` é falso: `veta` (não recomenda), `condiciona` (recomenda com condição); `objetivo` indica a que objetivo o ativo serve quando `passa` é verdadeiro; `informa` só aparece na explicação |
| `mensagem_ok` / `mensagem_falha` / `alternativa` | Textos da resposta, com marcadores `{caracteristica}` e `{param.x}` |

Os limites (piso de 100% do CDI, ano 2040, segmentos S1/S2 etc.) ficam em `config.parametros` e são referenciados como `param.<chave>`. Uma checagem de qualidade falha o Job se uma regra citar um parâmetro que não existe.

**Motivo:** JSON Logic é um formato aberto, com avaliador pronto em TypeScript e Python, e cabe numa coluna de texto. A regra fica legível e testável sem código por regra.

**Exemplo de `se_faltar_dado`:** na regra "FGC não é carta branca", um emissor não encontrado na base reprova (não dá para provar que é banco grande); na regra "vencimento de 2040 em diante", um CDB de liquidez diária sem vencimento não é avaliado e a regra não aparece na resposta.

**Ordem de avaliação:** a falta de dado é checada antes de `aplica_se`. No JSON Logic, comparações com nulo seguem o JavaScript (`null <= 0` é verdadeiro), o que faria uma regra se aplicar por engano a um ativo sem o dado.

**Vencimento só com o ano:** quando o texto traz só o ano (ex.: "CDB 2028"), o motor considera o meio do ano (30/06) e avisa na resposta. Para o Tesouro, a busca troca pela data real de vencimento.

## D-015 · FIIs pelos informes da CVM

**Status:** aceita (Fase 2); substitui o "CSV curado" de D-005

**Contexto:** os informes mensal e trimestral de FII da CVM trazem composição do ativo, endereço de cada imóvel e participação de cada inquilino na receita. Um CSV montado à mão seria menor, desatualizaria e dependeria de fonte manual.

**Decisão:**
- **Ticker:** vem do ISIN da cota (`BRHGLGCTF004` → `HGLG11`). Só entram FIIs com ISIN no padrão e negociação em bolsa.
- **Tipo:** pela composição do ativo no informe mensal, com o limite `fii_tipo_pct_minimo` (50%): `TIJOLO` (imóveis), `DESENVOLVIMENTO` (imóveis, mas a maior parte em construção ou para venda), `PAPEL` (CRI, LCI, LIG e similares), `FOF` (cotas de FII), `AGRO` (segmento agro) e `HIBRIDO` (nenhum domina).
- **Imóveis:** contam só os "imóveis para renda acabados" do trimestre mais recente.
- **Estados:** a última sigla de UF encontrada no endereço do imóvel. O endereço é texto livre; imóveis sem sigla reconhecível ficam sem UF e não contam (a coluna `n_imoveis_sem_uf` mostra quantos).
- **Inquilinos:** `pct_maior_inquilino` é a maior participação de uma linha de inquilino na receita do FII. Shoppings costumam informar 0% em todas as linhas; nesse caso o valor fica nulo e a regra de inquilino único não é avaliada.

**Limitação:** Fiagro não está nos informes de FII. Um Fiagro digitado não é encontrado na base e recebe a resposta "não encontrei dados".

## D-016 · Fundos: escada de liquidez, histórico e administrador

**Status:** aceita (Fase 2)

**Decisão:**
- **Prazo de resgate (`dias_resgate`):** `QT_DIA_PAGTO_RESGATE` do extrato da CVM, que é o prazo total até o pagamento. Se faltar, vale o prazo de conversão.
- **Histórico:** desde a data mais antiga entre o início da classe e a constituição e o registro do fundo. Na adaptação à CVM 175 muitas classes foram registradas de novo, e usar só a data da classe faria fundos antigos parecerem novos.
- **Fundo de fundos:** campo `FUNDO_COTAS` do extrato; sem extrato, `Classe_Cotas` do cadastro.
- **"Instituição grande" do fundo DI:** segmento prudencial do administrador no IF.data, pelo CNPJ base.
- **Rentabilidade contra o CDI:** cota do fim do mês, em janelas de 12, 24 e 36 meses (`gold.rentabilidade_janela`). O informe diário é coletado para os últimos 37 meses; meses fechados já enviados não são baixados de novo.

## D-017 · Ações: fundamentos pela DFP

**Status:** aceita (Fase 2)

**Contexto:** os três filtros da regra 4.6 precisam de números. As APIs gratuitas de fundamentos são instáveis ou pedem cadastro; a CVM publica as demonstrações financeiras de todas as companhias abertas.

**Decisão:**
- **Tickers e segmento de listagem:** formulário cadastral (FCA) da CVM.
- **Setor:** cadastro de companhias abertas da CVM.
- **Lucro e patrimônio:** DFP dos dois últimos exercícios fechados. As contas são achadas pela descrição padronizada no segundo nível do plano de contas, porque o código muda entre empresas comuns e bancos.
- **Filtros, com limites em `config.parametros`:**
  - qualidade do ativo: lucro dos controladores positivo nos dois exercícios e ROE de pelo menos 10%;
  - qualidade da gestão: segmento Novo Mercado ou Nível 2;
  - preço: P/L de até 15.
- **Valor de mercado:** ações em circulação (capital menos tesouraria) × último preço de cada espécie.
- **Escala das ações:** algumas companhias informam a composição do capital em milhares de ações, sem indicar a escala (na DFP de 2025: Vale, Itaú, Taesa). O ETL compara com o número de ações implícito em lucro / LPA e multiplica por 1.000 quando a razão fica entre 300 e 3.000. Sem essa correção, o P/L do Itaú saía 0,01.
- **P/L:** preço do ticker / LPA básico da espécie (ON ou PN), que a DFP informa em R$ por ação. Sem LPA da espécie, e para units, valor de mercado / lucro dos controladores.

**Limitação:** a DFP não traz a composição das units; o P/L de uma unit vem do valor de mercado da companhia.

## D-018 · Interpretações da filosofia onde as regras parecem conflitar

**Status:** aceita (Fase 2)

| Situação | Decisão | Motivo |
| --- | --- | --- |
| CDB prefixado ou IPCA+ de banco grande | Recomenda com condição | A filosofia diz que pré e IPCA+ "entram por Tesouro"; o CDB não é proibido, mas não é a via preferida |
| Tesouro Selic | Recomenda com condição | É título público (o mais seguro), mas a filosofia põe o pós-fixado no CDB de banco grande |
| CDB de liquidez diária de banco grande | Recomenda com condição, para a reserva | Segue o exemplo do enunciado (Itaú 100% CDI): serve como a parte da reserva com resgate imediato |
| FIDC | Não é vetado como estruturado | A filosofia cita o FIDC como caso em que o fundo vale mais que o ativo direto |
| FIP e FIIM | Vetados como produto estruturado | Ilíquidos e fora da escada de liquidez |
| Fundo de renda fixa sem rentabilidade conhecida | Reprovado | A regra "100% do CDI ou menos é reprovado" não pode ser verificada; na dúvida, reprova |
| Fundo de ações | Não recomenda | Nenhuma regra o encaixa num objetivo; a filosofia põe ações direto na aposentadoria. As regras da escada de liquidez valem só para fundos de renda fixa e FIDC, para que um fundo de ações D+3 não caia em "objetivo com data" (renda variável nunca entra para 1 a 5 anos) |
| FII de papel ou híbrido | Recomenda com condição | Pode entrar, desde que a carteira de FIIs fique com pelo menos 50% em tijolo |
| Fundo D+0 de administrador que não é S1/S2 | Objetivo com data (não reserva) | A reserva exige instituição grande; a escada de liquidez aceita D+0 para objetivo com data |
| Renda variável | Só aposentadoria | Nunca para objetivo de 1 a 5 anos (4.1) |

## D-019 · Bronze das fontes grandes: arquivo vigente

**Status:** aceita (Fase 2)

**Decisão:** nas fontes da CVM e nas cotações, a bronze lê a versão mais recente de cada arquivo entre todas as coletas (`arquivos_vigentes`), e não todas as cópias. Os zips são extraídos para o Volume `bronze.extraido` e cada CSV é lido com o próprio cabeçalho, unido aos outros pelo nome da coluna.

**Motivo:** o informe diário é incremental (cada coleta traz só os meses novos), então ler todas as coletas é necessário; ler todas as cópias de um mesmo arquivo só duplicaria dados. Ler arquivo por arquivo evita que o Spark aplique o cabeçalho de um ano a outro, quando o layout muda (como antes e depois da CVM 175).

## D-020 · Busca do ativo pelo texto

**Status:** aceita (Fase 4)

**Decisão:**
- **Emissor de renda fixa bancária:** primeiro pelo apelido (`config.emissores_apelidos`); senão, o nome digitado precisa *abrir* o nome da instituição no IF.data, com ou sem "banco" na frente. Buscar a palavra em qualquer posição casava nomes errados: "CDB Banco Pequeno" encontrava "HR Sociedade de Crédito... de Pequeno Porte".
- **Candidatos a nome:** o parser manda o nome sem as palavras genéricas ("brasil"), a primeira palavra e o nome completo ("banco do brasil"). O nome completo casa apelidos com mais de uma palavra.
- **Texto sem tipo nem ticker** ("Petrobras", "BB Renda Fixa Curto Prazo Automático"): a busca tenta o nome em ações e FIIs (prefere a ação ON e a maior empresa) e depois em fundos. A resposta avisa como o texto foi entendido ("Entendi Petrobras como o ticker PETR3").
- **Vários fundos com o mesmo nome:** só os abertos ao público; prefere os que informam o prazo de resgate e, entre eles, o de maior patrimônio. A resposta diz quantos foram encontrados e sugere o CNPJ.
- **Tesouro sem ano:** se só um título do tipo está à venda, ele é usado; senão, a resposta lista os anos à venda e pede o vencimento.

**Limitação:** um nome que não está em nenhuma tabela (banco fora do IF.data, empresa sem ação na bolsa) não é encontrado. A análise segue com as características digitadas, e as regras com `se_faltar_dado = reprova` decidem.

## D-021 · Telas e gráfico

**Status:** aceita (Fase 6)

**Decisão:**
- **Gráfico próprio em SVG**, sem biblioteca: duas séries e um eixo não justificam uma dependência, e o SVG à mão dá controle sobre acessibilidade (teclado, leitor de tela) e sobre as cores do design system.
- **Retorno acumulado desde o início da janela**, um eixo só. Os números da legenda saem da mesma série que desenha as linhas, para a tela nunca mostrar dois valores diferentes para a mesma janela (conferido: batem com `gold.rentabilidade_janela`).
- **Comparação:** contra o CDI, "% do CDI" (a medida que a filosofia usa); contra IFIX, Ibovespa e IPCA, a diferença em pontos percentuais.
- **Cores:** ativo azul (`#1E6EF4` no claro, `#409CFF` no escuro) e benchmark cinza (`#6C6C70` e `#7C7C80`). No validador de paleta, passam em separação para daltonismo (ΔE ≥ 18), separação normal (ΔE ≥ 19) e contraste (≥ 3:1). O cinza reprova de propósito no piso de saturação: ele é o tom de "fundo" da ênfase, não uma cor de categoria. O cinza do escuro foi escurecido em relação ao `systemGray` do HIG porque o claro ficava a ΔE 13 do azul.
- **Regras na resposta:** as que decidiram ficam abertas, com a alternativa ao lado da regra violada; as demais ficam recolhidas em "Outras regras avaliadas", para o veredito não se perder entre 15 linhas.
- **Ativo não identificado** usa a mesma tela de resultado: o motor responde "não recomenda" e diz o que faltou, em vez de uma tela de erro.
- **Sem barra lateral:** o enunciado não define navegação. A tela inicial é só a pergunta, a busca e exemplos; as áreas de apoio ficam como links numa barra fina no topo (hoje só a Auditoria; ver D-027). Barra lateral e barra de abas davam a quatro áreas o mesmo peso, quando só uma é a tarefa principal.
- **A Auditoria** é componente de servidor com `Suspense`: o cabeçalho sai pré-renderizado e o conteúdo chega do Databricks (ou do Supabase) em streaming, com esqueleto no lugar.

## D-022 · Robustez: limite de requisições e testes de ponta a ponta

**Status:** aceita (Fase 7)

**Decisão:**
- **Limite por IP em janela deslizante**, em memória: 20 análises por minuto (`LIMITE_ANALISES_POR_MINUTO`) e 6 warm-ups por minuto. Acima disso, 429 com `Retry-After`, e a tela diz quanto esperar. O IP vem do primeiro endereço de `x-forwarded-for`, que a Vercel preenche.
- **Testes de ponta a ponta com dados reais**, sem mock do Databricks: o que se quer provar é que a plataforma responde certo com as tabelas do ETL. Só os estados de erro (Databricks fora do ar, 429) usam resposta interceptada, porque não dá para provocá-los de forma confiável.
- **Acessibilidade com axe** em todas as telas, no claro e no escuro, abrindo o conteúdo recolhido. Seções com título passaram a ter nome acessível (`aria-labelledby`), o que também deixa os testes achar cada parte pela função, como um leitor de tela acha.
- **O que o axe achou e foi corrigido:**
  - contraste do texto dos selos e do azul de destaque no modo claro (3,8 a 4,4:1): as cores ficaram mais escuras, todas acima de 4,5:1;
  - rótulo secundário sobre o fundo cinza (4,49:1): opacidade de 0,72 para 0,76;
  - `<dt>`/`<dd>` dois níveis abaixo do `<dl>` na tabela de fundamentos: o separador recuado virou pseudo-elemento;
  - tabela mês a mês com rolagem própria sem foco pelo teclado: ganhou `tabIndex` e nome.
- **Token nos testes locais:** o build de produção só aceita `DATABRICKS_TOKEN` (nunca o CLI). Para rodar os testes sem criar um token pessoal, a configuração do Playwright pega um token temporário do CLI e o passa só ao servidor de teste.

**Limitação:** o limite em memória vale por instância do servidor; na Vercel, instâncias diferentes contam à parte. Para um limite global, o mesmo contrato (`verificar(chave)`) iria para um Redis ou para as regras de firewall da Vercel. Para o volume de uma avaliação, a versão em memória basta e não adiciona serviço.

## D-023 · Exemplos com rolagem infinita

**Status:** aceita

**Decisão:**
- Os sete exemplos do enunciado vêm primeiro, escritos à mão. Ao chegar no fim da lista, `GET /api/exemplos?pagina=N` traz mais 12 da base: títulos do Tesouro à venda, FIIs e ações com cotação e fundos abertos com prazo de resgate. As classes são intercaladas e cada uma vem na ordem de relevância (vencimento, patrimônio, valor de mercado). A página fica 10 minutos em memória no servidor; a rota tem limite próprio (60 por minuto por IP).
- **Mosaico estável:** os cards vão para colunas fixas (card n na coluna n mod colunas). Com colunas CSS, cada carga nova redistribuiria tudo e os cards já vistos pulariam de lugar.
- **Acessível:** um botão "Carregar mais exemplos" fica no fim da lista; o `IntersectionObserver` o aciona sozinho ao rolar, e quem usa teclado aperta o botão. O total carregado é anunciado ao leitor de tela; falha mostra "Tentar de novo".
- **Logos:** cada card vem da API com o logo já resolvido (ticker, gestora, emissor ou Tesouro; ver D-024); sem marca conhecida, o ícone da classe.
- **Fundos** entram pelo nome (o texto que vai para a busca): a busca põe primeiro o fundo cujo nome completo é igual ao digitado, então o card abre exatamente aquele fundo, sem precisar de CNPJ.

## D-024 · Logos dos ativos

**Status:** aceita

**Decisão:**
- **Logo é da marca, não do ativo.** Ações e FIIs usam o ícone do ticker; fundos, a gestora (ou o administrador, ou o nome do fundo); CDB/LCI, o emissor; títulos, o Tesouro. A associação é calculada em tempo de execução a partir das colunas do gold, pelos padrões de nome em `web/lib/logos/marcas.json`: regras de apresentação como dados, sem `if` por ativo.
- **Arquivos pré-armazenados** em `web/public/logos`, servidos como estáticos (CDN da Vercel). A aplicação nunca busca logo de terceiros em tempo de execução.
- **Fonte por ticker:** icons.brapi.dev, escolhida pela cobertura (584 de 1.004 tickers da base). É uma fonte não oficial e sem licença declarada; cada arquivo passa por validação antes de ser gravado. Bancos e gestoras sem ticker vêm do Wikimedia Commons (domínio público) ou do site oficial.
- **Gestora dos FIIs** passou a ser gravada em `gold.dim_fii` (`gestor_nome`, `administrador_nome`, de `silver.fundo_classe`): FIIs sem ícone próprio herdam o da gestora. Por isso a task `fii` do Job agora depende de `fundos`.
- **Gestoras descobertas pelos FIIs:** quando pelo menos dois FIIs da mesma gestora têm exatamente o mesmo ícone (e ele é o da maioria), esse é o logo da gestora; vale para os FIIs sem ícone e para os fundos dela (`gestoras.json`). Marcas curadas em `marcas.json` têm prioridade.
- **O administrador não define o logo:** ele presta serviço ao fundo; usar a marca dele daria o logo do BTG ou do Itaú a fundos de gestoras independentes.
- **Sem logo inventado:** marca não encontrada fica com o ícone da classe. Kapitalo, Absolute, Icatu e Oliveira Trust não têm logo em fonte aberta; o da Regia só existe em versão branca e foi descartado.
- **Cobertura:** 90% das ações, 61% dos FIIs e 52% dos fundos abertos (86% do patrimônio).


## D-025 · Busca tolerante a erro

**Status:** aceita

**Contexto:** o enunciado pede entrada livre, "como falaria com um assessor" (2.1), com `fundo XP Crédito Privado` entre os exemplos. A busca exigia cada palavra exata no nome, e os cards de fundo mandavam o CNPJ.

**Decisão:**
- **Nomes:** casamento aproximado palavra por palavra, no SQL do Databricks (`levenshtein`, `startswith`, `exists`): igual vale 3 pontos, começo de palavra (letras faltando no fim) 2, até 1 ou 2 letras diferentes 1. Palavras de até 4 letras só casam iguais ou como começo, para não trocar "vale" por outra empresa. Ordenação pela pontuação e, no empate, pelo critério que já existia (ação ON, maior valor de mercado, fundo que informa resgate, maior patrimônio).
- **Palavras de tipo:** corrigidas no parser com no máximo 1 erro e só para uma única palavra mais próxima do vocabulário. Com 2 erros, "rendimento" virava "vencimento"; palavras comuns em nomes ficam protegidas.
- **"ação" e "FII" no texto** restringem a busca à classe; antes, "ação Vale" não procurava pelo nome.
- **Honestidade:** casamento aproximado ou palavra corrigida sempre aparece nos avisos ("Não achei "petrobas" exatamente; entendi como PETROBRAS (PETR3). Se não for este, digite o ticker."). Sem candidato próximo, a resposta continua "não encontrei", como exige o item de ativo desconhecido.
- **Nada por ativo:** a tolerância é genérica (distância de edição contra os nomes da base e o vocabulário de produtos), sem lista de apelidos de ativos (2.2).
- **Cards de fundo** mandam o nome, não o CNPJ; o nome completo igual tem prioridade, então o card abre exatamente aquele fundo.

**Limitação:** palavras curtas com erro (até 4 letras, como "cbd") não são corrigidas, e dois erros numa palavra de tipo também não.

## D-026 · Cards filtrados ao digitar e regra do Enter

**Status:** aceita (escolhida com o usuário)

**Pedido:** filtrar os cards enquanto a pessoa digita e, se o texto não for um nome exato, não pular para a análise, esperando o clique num card.

**Confronto com o desafio:** esperar sempre o card quebraria a entrada livre (2.1). Os exemplos do enunciado (`CDB Banco Inter 110% CDI liquidez diária`) não são ativos da base; para CDB, LCI e debênture a plataforma "extrai as características do texto digitado" (seção 3). Um ativo desconhecido também precisa de resposta honesta (item de ativo desconhecido). Nenhum desses teria card.

**Decisão (regra mista):**
- **Ao digitar** (a partir de 2 letras, 300 ms depois da última tecla): os cards mostram só os ativos da base cujo nome ou ticker casa com o texto, com a mesma tolerância da busca (D-025) e começo de palavra a partir de 2 letras; a rolagem infinita continua dentro do filtro (`GET /api/exemplos?busca=`).
- **Enter:**
  - texto com características (tipo, taxa, ticker, CNPJ: o parser reconhece a classe): analisa direto;
  - nome exato de um ativo da base: analisa direto;
  - nome só parecido: não analisa; mostra os cards e o aviso "Não achei um ativo chamado …";
  - nada parecido na base: analisa, e a resposta diz que não encontrou.
- Depois de uma análise, digitar outra coisa volta aos cards filtrados.

## D-027 · Sem as telas Regras e Dados

**Status:** aceita (pedido do usuário)

**Contexto:** as telas Regras (regras e parâmetros lidos de `config.regras`) e Dados (checagens de qualidade, coletas e tabelas) não são pedidas pelo enunciado. Ele pede as regras "como dado ou configuração" (é sobre onde ficam, não sobre uma tela) e checagens de qualidade no ETL, que os avaliadores conferem no próprio Databricks pelo convite ao workspace. Só a auditoria aparece, e como diferencial.

**Decisão:** remover as duas telas, os links da barra e o código que só elas usavam (`lib/dados/painel.ts`), para a plataforma ficar enxuta. Nada obrigatório muda: as regras continuam em `config.regras` e `config.parametros`, a análise continua citando as regras que decidiram, e as checagens continuam em `ops.dq_resultados`, no Job do ETL.


## D-028 · Ajustes da verificação contra o enunciado

**Status:** aceita

**Contexto:** verificação completa do site contra o enunciado, com ativos reais de cada regra.

**Decisões:**
- **Fiagros são "agro" (4.5).** O informe mensal da CVM não marca Fiagro, e eles declaram segmento "Outros" com carteira de CRA, então eram classificados como FII de papel (AAZQ11 saía "recomenda com condição"). O cadastro de fundos da CVM registra a classe como `FIAGRO`; o ETL passa a usar esse tipo regulatório para classificar o FII como `AGRO`, e a regra de veto que já existia vale para eles. É uma característica do ativo, não uma lista de tickers.
- **Renda variável com objetivo de 1 a 5 anos é vetada (4.1).** A regra estava cadastrada só como informativa e sempre "passava": "PETR4 para um objetivo em 3 anos" saía "recomenda, aposentadoria". Agora é veto quando a pessoa informa um prazo e ele não passa de `rv_prazo_minimo_anos` (5, em `config.parametros`); sem prazo informado, a regra não se aplica. A mudança foi só nos dados (`regras.json` e `parametros.csv`), sem mexer no motor.
- **"Fundo DI" prefere fundos referenciados DI.** "fundo DI Itaú liquidez diária" escolhia o maior fundo Itaú de qualquer tipo; quando o texto diz "DI" ou "referenciado", a busca põe os referenciados DI na frente.


## D-029 · Espera da análise e gráfico para leigos

**Status:** aceita (pedido do usuário)

**Contexto:** a primeira consulta do dia liga o SQL Warehouse e pode levar até meio minuto; com o banco quente, a resposta vem em 1 a 2 s e a tela piscava do carregamento para o resultado. O gráfico mostrava as duas linhas e os percentuais, mas pedia que a pessoa soubesse ler retorno acumulado e o que é cada índice. O enunciado (2.1) pede o gráfico de 12, 24 e 36 meses contra um benchmark (CDI, IPCA, Ibovespa ou IFIX); nada disso muda.

**Decisões:**
- **Espera em etapas.** "Pesquisando no Databricks", "Analisando o ativo pelas regras da filosofia", "Montando fundamentos e gráfico", avançando pelo tempo (a API responde de uma vez, não há eventos de progresso). Depois de 4 s, uma linha explica que a primeira consulta liga o servidor. Quando a resposta chega, as etapas que faltam ganham check uma a uma (280 ms), aparece "Análise pronta" e o resultado entra com um fade curto. Erros aparecem na hora.
- **Espera completa só com o banco frio.** `GET /api/estado` lê o estado do SQL Warehouse (`GET /api/2.0/sql/warehouses/{id}`, coberto pelo token de escopo `sql`) sem ligá-lo. Fora de `RUNNING`, a tela mostra as etapas desde o início. Com o banco quente, mostra só um indicador discreto ("Analisando…", que surge depois de 300 ms) e o resultado entra direto; as etapas só aparecem se a resposta passar de 3 s. Sem conseguir ler o estado, o limite é 1 s. O limite de tempo também cobre o que o estado do warehouse não mostra, como a função da Vercel ligando a frio.
- **Gráfico explicado.** Uma frase no topo diz o resultado em português ("Em 1 ano, este ativo rendeu 9,1%; …") e um selo diz se foi melhor ou pior que o índice, em pontos percentuais. Os números também aparecem em reais (R$ 1.000 aplicados no início viraram quanto), na legenda, no toque/mouse de cada mês e na tabela. Uma linha explica o índice de comparação, e a maior queda do período (de um pico a um vale) mostra o risco de oscilação que o número final esconde.
- **Índice publicado com atraso.** O IPCA de um mês sai no mês seguinte, então o último ponto do gráfico pode não ter o índice. Antes a comparação sumia; agora ela usa o último mês com os dois valores e diz "até out/26", com o retorno do ativo nesse mesmo mês, para comparar igual com igual.
