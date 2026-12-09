# Recomendador de Ativos

A pessoa digita um ativo em texto livre (`CDB Banco Itaú 100% CDI liquidez diária`, `Tesouro IPCA+ 2035`, `HGLG11`, `fundo XP Crédito Privado`) e a plataforma responde se ele é recomendado, aplicando a filosofia de investimento da Arko às **características** do ativo. Todos os dados vêm do Databricks, consultado na hora.

**Plataforma:** https://desafio-arko.vercel.app (aberta, sem login)

| Tela inicial | Recomenda com condição |
| --- | --- |
| ![Tela inicial com a busca e os exemplos](docs/imagens/01-inicio.png) | ![CDB Itaú: recomenda com condição para a reserva de emergência, com as regras que decidiram](docs/imagens/02-cdb-itau.png) |
| **Não recomenda, com alternativa** | **Fundamentos e dividend yield** |
| ![Tesouro IPCA+ 2045: não recomenda pela regra do vencimento de 2040 em diante](docs/imagens/03-tesouro-2045.png) | ![HGLG11: tabela de fundamentos e dividend yield de 12 meses](docs/imagens/04-hglg11-fundamentos.png) |
| **Rentabilidade contra o benchmark** | **Ativo desconhecido** |
| ![HGLG11: gráfico de 36 meses contra o IFIX](docs/imagens/05-hglg11-grafico.png) | ![XPTO99: resposta honesta, sem erro](docs/imagens/06-desconhecido.png) |
| **Auditoria** | **Celular, tema escuro** |
| ![Auditoria com as consultas e o veredito de cada uma](docs/imagens/07-auditoria.png) | ![Tesouro IPCA+ 2035 no celular, tema escuro](docs/imagens/08-celular-escuro.png) |

## Arquitetura

```
Navegador ──POST /api/analisar──▶ Next.js na Vercel (servidor)
                                   1. parser: texto → tipo, taxa, indexador, vencimento, ticker, nome
                                   2. resolvedor: busca o ativo no gold ───────────┐
                                   3. motor: características + config.regras       │ SQL Statement API
                                   4. resposta: veredito, fundamentos, gráfico, DY │ (consultas parametrizadas)
                                   5. auditoria → Supabase                         ▼
                                                     Databricks: SQL Warehouse → Unity Catalog `arko`
                                                     (bronze → silver → gold + config, alimentado pelo ETL)
```

- **Tudo em tempo de execução:** cada análise consulta o Databricks. Só regras, parâmetros e objetivos ficam até 60 s em memória.
- **Sem LLM e sem `if` por ativo:** a entrada é interpretada por regex e tabelas de referência; o veredito sai só das regras. Um teste falha se aparecer ticker ou nome de banco no motor ([sem-if-por-ativo.test.ts](web/lib/engine/__tests__/sem-if-por-ativo.test.ts)).
- **Supabase** guarda só a auditoria (texto, veredito, regras); nenhum dado de ativo ([D-001](docs/decisoes.md#d-001--papel-do-supabase-só-login-e-auditoria)).
- **Stack:** Next.js + TypeScript + Tailwind (layout no Apple HIG), Vercel, Databricks Free Edition, Supabase.

Busca tolerante a erro, design system, gráfico, telas, testes e logos: [docs/detalhes.md](docs/detalhes.md). Decisões: [docs/decisoes.md](docs/decisoes.md).

## Fontes

| Dado | Fonte |
| --- | --- |
| CDI, Selic, IPCA | [SGS do Banco Central](https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados) |
| Preços e taxas do Tesouro Direto | [Tesouro Transparente](https://www.tesourotransparente.gov.br/ckan/dataset/taxas-dos-titulos-ofertados-pelo-tesouro-direto) |
| Porte dos bancos (segmento S1 a S5) | [IF.data do Banco Central](https://olinda.bcb.gov.br/olinda/servico/IFDATA/versao/v1/odata/) |
| Fundos: cadastro, prazos de resgate, cota diária | [Dados abertos da CVM](https://dados.cvm.gov.br/dados/FI/) |
| FIIs: segmento, imóveis, inquilinos | [CVM: informes mensal e trimestral de FII](https://dados.cvm.gov.br/dados/FII/DOC/) |
| Ações: setor, tickers, lucro, patrimônio | [CVM: companhias abertas (cadastro, FCA, DFP)](https://dados.cvm.gov.br/dados/CIA_ABERTA/) |
| Cotações e proventos de ações e FIIs, Ibovespa, IFIX (proxy XFIX11) | Yahoo Finance (5 anos) |
| Regras, parâmetros, objetivos, apelidos de bancos | Arquivos curados em [etl/seeds](etl/seeds) |

CDB, LCI, LCA e debêntures não têm base pública: as características saem do texto e o emissor é cruzado com o IF.data ou com as companhias abertas, como o enunciado permite.

## Modelo das tabelas

Catálogo `arko` (Unity Catalog, Delta). Cada camada é recriada a cada execução; `ops.dq_resultados` acumula o histórico das checagens de qualidade.

| Camada | Conteúdo |
| --- | --- |
| `bronze` | Arquivos brutos no Volume `bronze.landing` (com manifesto: URL, tamanho, SHA-256) e tabelas com todos os campos como texto |
| `silver` | Dados limpos e tipados por fonte (`sgs_serie`, `tesouro_preco_taxa`, `fundo_cota_diaria`, `fii_imovel`, `cotacao_diaria`…) |
| `gold` | O que a aplicação consulta: `dim_titulo_publico`, `dim_instituicao_financeira`, `emissor_apelido`, `dim_fundo`, `dim_fii`, `dim_acao`, `fato_benchmark`, `fato_cotacao`, `fato_provento`, `serie_mensal`, `rentabilidade_janela`, `dy_12m` |
| `config` | `regras` (JSON Logic), `parametros` (limites), `objetivos` (ordem de alocação), `emissores_apelidos`, `benchmarks` |
| `ops` | `dq_resultados`: duplicidade, buraco no histórico, cota zerada, frescor e outras checagens; as graves fazem o Job falhar ([D-012](docs/decisoes.md#d-012--severidade-das-checagens-de-qualidade)) |

Rentabilidade entre duas datas: `índice(fim) / índice(início) - 1`, com o índice acumulado do benchmark, o retorno total (ações e FIIs), a cota (fundos) ou o PU (Tesouro).

## Como rodar

**Aplicação** (variáveis em [web/.env.example](web/.env.example)):

```bash
cd web
pnpm install
cp .env.example .env.local   # Databricks e, opcional, Supabase
pnpm dev
pnpm test && pnpm e2e        # 114 testes unitários; 70 de ponta a ponta e acessibilidade
```

**ETL do zero** (Python 3.12 e [Databricks CLI](https://docs.databricks.com/dev-tools/cli/install.html) com um perfil autenticado):

```bash
cd etl
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt   # Linux/macOS: .venv/bin/python
.venv/Scripts/python executar.py --profile arko --recriar
```

O `executar.py` cria catálogo, schemas e Volume; baixa as fontes fora do Databricks e envia para o Volume (o compute serverless do Free Edition não acessa a internet, [D-009](docs/decisoes.md#d-009--download-fora-do-databricks-e-ingestão-por-volume)); publica o Asset Bundle e roda o Job `etl-arko` (config → domínios em paralelo → rentabilidade → qualidade). Do zero: cerca de 35 min de coleta e 6 min de Job. `--sem-coleta` reprocessa o que já foi enviado.

## Como uma regra é avaliada

Cada regra de `config.regras` é um dado: classes a que se aplica, características que exige (`requer`), condição de aplicação (`aplica_se`) e teste (`passa`), ambos em JSON Logic, com limites vindos de `config.parametros`. Trocar o piso de 100% do CDI é mudar um parâmetro, não código.

1. **Interpretar o texto** ([parser.ts](web/lib/engine/parser.ts)): tipo, indexador, taxa, liquidez, vencimento, ticker, CNPJ e nome candidato.
2. **Buscar os dados** ([resolver.ts](web/lib/dados/resolver.ts)): segmento do banco, dados do fundo, do FII, da ação ou do título no gold.
3. **Montar as características** ([caracteristicas.ts](web/lib/engine/caracteristicas.ts)): `emissor.segmento`, `prazo_anos`, `taxa.equivalente_bruto_pct_cdi`, `fundo.dias_resgate`, `fii.n_ufs`…
4. **Avaliar** ([avaliador.ts](web/lib/engine/avaliador.ts)): falta dado exigido → reprova ou ignora, conforme a regra; `aplica_se` falso → não se aplica; senão `passa` decide entre atende e viola.
5. **Decidir:**

| Situação | Veredito |
| --- | --- |
| Alguma regra `veta` violada | **Não recomenda**, com a alternativa da regra |
| Nenhuma regra `objetivo` atendida | **Não recomenda** |
| Alguma regra `condiciona` violada | **Recomenda com condição** |
| Senão | **Recomenda**, para o primeiro objetivo atendido na ordem de alocação |

**Exemplo:** `CDB Banco Itaú 100% CDI liquidez diária` → apelido "itau" → Itaú Unibanco, segmento **S1** → "O FGC não é carta branca" (`emissor.segmento in param.segmentos_banco_grande`) atende → "Reserva: CDB de liquidez diária de banco grande" atende → "Liquidez diária serve à reserva" vira a condição → **Recomenda com condição: reserva de emergência**.

Os testes do motor cobrem os quatro exemplos do enunciado, mais de 40 ativos inventados de todas as classes e 60 CDBs aleatórios que só podem depender do segmento do banco.

## O que ficou de fora

- **Regras de carteira** (70/30, 40/40/20, "nunca menos de 50% em tijolo"): a plataforma avalia um ativo por vez e não conhece a carteira; viram lembrete na condição, não veto ([D-018](docs/decisoes.md)).
- **Previdência e dólar** não são classes analisadas; **"quem está começando fica em renda fixa"** depende do cliente, que a plataforma não conhece.
- **Ações:** os três filtros usam o que a base pública tem (lucro, ROE, governança, P/L); não há análise qualitativa da gestão.
- **CDB, LCI, LCA e debêntures:** sem histórico público, o gráfico é uma simulação da taxa sobre o CDI e o IPCA reais, marcada na tela.
- **IFIX** medido pelo ETF XFIX11 ([D-007](docs/decisoes.md)); **cotações** do Yahoo Finance, não de fonte oficial da B3.
- **Login:** não há; a plataforma é aberta. **Link de uma análise** não é compartilhável (a URL fica limpa).
- **Limite de requisições** em memória, por instância; um limite global pediria Redis.
- **Logos** em parte de fonte não oficial (icons.brapi.dev); são só apresentação.
