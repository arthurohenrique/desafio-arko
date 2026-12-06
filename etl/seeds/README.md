# seeds

Arquivos curados à mão e versionados no repositório. O ETL carrega estes arquivos em tabelas Delta. A aplicação nunca lê estes arquivos diretamente: tudo passa pelo Databricks.

Arquivos previstos (entram nas Fases 1 e 2):

| Arquivo | Tabela de destino | Conteúdo |
| --- | --- | --- |
| `regras.json` | `arko.config.regras` | Regras da filosofia de investimento, uma por linha, com condição em JSON Logic |
| `parametros.csv` | `arko.config.parametros` | Limites usados pelas regras (ex.: piso de 100% do CDI, ano máximo do varal) |
| `objetivos.csv` | `arko.config.objetivos` | Objetivos na ordem de alocação (reserva, objetivo com data, varal, aposentadoria) |
| `emissores_apelidos.csv` | `arko.silver.emissor_apelido` | Nomes populares de emissores ligados ao CNPJ (ex.: "itau" → Itaú Unibanco) |
| `fiis.csv` | `arko.silver.fii_cadastro` | Tipo, nº de imóveis, inquilinos e estados de cada FII, com a fonte de cada linha |

Toda linha curada registra a fonte (URL ou documento) e a data da coleta.
