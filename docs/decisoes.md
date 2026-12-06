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
| Cadastro de FIIs (tipo, imóveis, inquilinos, estados) | CSV curado a partir dos relatórios gerenciais, com fonte por linha |

**Observação:** desde a Resolução CVM 175 o cadastro de fundos tem um layout novo (`registro_fundo_classe`). O ETL precisa tratar o layout antigo e o novo.

## D-006 · Layout baseado no Apple HIG, adaptado para web

**Status:** aceita (Fase 0)

**Contexto:** o layout segue o Apple Human Interface Guidelines. A fonte SF Pro e os SF Symbols têm licença restrita a apps das plataformas Apple.

**Decisão:**
- fonte pela pilha do sistema (`-apple-system, BlinkMacSystemFont, system-ui`, com Inter como alternativa), que exibe SF em aparelhos Apple sem embutir a fonte;
- ícones Lucide no lugar dos SF Symbols;
- tokens de cor semânticos, modo escuro, alvos de toque de 44 px e contraste mínimo de 4,5:1, como pede o HIG.

## D-007 · Proxy do IFIX

**Status:** proposta (confirmar na Fase 2)

**Contexto:** não há série histórica gratuita e estável do IFIX.

**Decisão proposta:** usar o ETF XFIX11 como proxy do IFIX no gráfico de FIIs, com a indicação "proxy" na tela.

## D-008 · O que é "banco grande"

**Status:** proposta (confirmar na Fase 2)

**Decisão proposta:** instituição dos segmentos prudenciais S1 ou S2 do Banco Central. A lista de segmentos fica no parâmetro `segmentos_banco_grande`, então mudar o critério não exige mexer em código.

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
