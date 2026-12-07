# Databricks notebook source
# MAGIC %md
# MAGIC # 40 · Gold: tabelas prontas para a aplicação
# MAGIC
# MAGIC | Tabela | Conteúdo |
# MAGIC | --- | --- |
# MAGIC | `gold.fato_benchmark` | CDI, Selic e IPCA por data, com o índice acumulado para calcular rentabilidade em qualquer janela |
# MAGIC | `gold.dim_titulo_publico` | Um título do Tesouro por linha: tipo, indexador, vencimento e se ainda é negociado |
# MAGIC | `gold.fato_titulo_preco` | Preço e taxa diários de cada título |

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

from pyspark.sql import Window

# COMMAND ----------

# MAGIC %md
# MAGIC ## Benchmarks
# MAGIC
# MAGIC `indice_acumulado` multiplica os fatores `(1 + variação)` desde a primeira data da série. A rentabilidade entre
# MAGIC duas datas é `indice_acumulado(fim) / indice_acumulado(início) - 1`. O produto é calculado como a exponencial da
# MAGIC soma dos logaritmos, porque o Spark não tem produto acumulado.

# COMMAND ----------

acumulado = Window.partitionBy("indice").orderBy("data").rowsBetween(Window.unboundedPreceding, Window.currentRow)

benchmark = (
    spark.table(tabela("silver", "sgs_serie"))
    .filter(F.col("valor").isNotNull() & F.col("data").isNotNull() & F.col("indice").isNotNull())
    .select(
        "indice",
        "periodicidade",
        "data",
        F.col("valor").alias("variacao_pct"),
        (F.lit(1) + F.col("valor").cast("double") / 100).alias("fator"),
    )
    .withColumn("indice_acumulado", F.exp(F.sum(F.log("fator")).over(acumulado)))
)

gravar(
    benchmark,
    "gold",
    "fato_benchmark",
    "Benchmarks (CDI, Selic, IPCA) por data. variacao_pct é a variação no período (dia ou mês); "
    "indice_acumulado começa na primeira data da série",
)

# COMMAND ----------

# MAGIC %md
# MAGIC ## Títulos públicos
# MAGIC
# MAGIC O id do título junta o tipo e a data de vencimento (ex.: `TESOURO_IPCA_MAIS_2035-05-15`). O nome de exibição usa o
# MAGIC ano comercial: para Renda+ e Educa+ é o ano de conversão, não o de vencimento (coluna `ajuste_ano_nome` em
# MAGIC `config.titulos_publicos_tipos`).
# MAGIC
# MAGIC Preços nulos ou zerados ficam fora do fato; o notebook de qualidade conta quantos foram descartados.

# COMMAND ----------

tipos = spark.table(tabela("config", "titulos_publicos_tipos"))
precos = spark.table(tabela("silver", "tesouro_preco_taxa"))

data_mais_recente = precos.agg(F.max("data_base")).first()[0]

id_titulo = F.concat_ws(
    "_",
    F.upper(F.regexp_replace(F.regexp_replace("tipo_titulo", r"\+", " MAIS"), r"[^A-Za-z0-9]+", "_")),
    F.date_format("data_vencimento", "yyyy-MM-dd"),
)

dim_titulo = (
    precos.groupBy("tipo_titulo", "data_vencimento")
    .agg(F.min("data_base").alias("primeira_data"), F.max("data_base").alias("ultima_data"))
    .join(tipos, "tipo_titulo", "left")
    .select(
        id_titulo.alias("id_titulo"),
        F.concat_ws(" ", "tipo_titulo", (F.year("data_vencimento") + F.col("ajuste_ano_nome")).cast("string")).alias(
            "nome_exibicao"
        ),
        "tipo_titulo",
        "indexador",
        "juros_semestrais",
        "categoria",
        "data_vencimento",
        F.year("data_vencimento").alias("ano_vencimento"),
        "primeira_data",
        "ultima_data",
        (F.col("ultima_data") == F.lit(data_mais_recente)).alias("em_negociacao"),
    )
)

gravar(
    dim_titulo,
    "gold",
    "dim_titulo_publico",
    "Títulos do Tesouro Direto: um por tipo e vencimento. em_negociacao indica se o título "
    "aparece na data mais recente do arquivo",
)

# COMMAND ----------

fato_preco = (
    precos.filter(F.col("pu_base").isNotNull() & (F.col("pu_base") > 0) & F.col("data_base").isNotNull())
    .select(
        id_titulo.alias("id_titulo"),
        F.col("data_base").alias("data"),
        "taxa_compra",
        "taxa_venda",
        "pu_compra",
        "pu_venda",
        "pu_base",
    )
)

gravar(
    fato_preco,
    "gold",
    "fato_titulo_preco",
    "Preço unitário (R$) e taxa (% ao ano) diários de cada título do Tesouro Direto",
)
