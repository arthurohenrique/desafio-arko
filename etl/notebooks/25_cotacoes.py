# Databricks notebook source
# MAGIC %md
# MAGIC # 25 · Cotações e proventos (Yahoo Finance)
# MAGIC
# MAGIC Preço diário de fechamento e proventos de 5 anos de ações, FIIs e índices de referência.
# MAGIC
# MAGIC | Camada | Tabela | Conteúdo |
# MAGIC | --- | --- | --- |
# MAGIC | bronze | `yahoo_cotacao` | Um registro por símbolo e pregão, como veio da API |
# MAGIC | bronze | `yahoo_provento` | Um registro por símbolo e data de provento |
# MAGIC | bronze | `yahoo_simbolo` | Metadados de cada símbolo (nome, tipo, moeda) |
# MAGIC | silver | `cotacao_diaria` | Ticker × data: fechamento e volume, sem duplicidade |
# MAGIC | silver | `provento` | Ticker × data: valor por cota/ação |
# MAGIC | gold | `fato_cotacao` | Fechamento, provento do dia e índice de retorno total (preço + proventos reinvestidos) |
# MAGIC | gold | `fato_provento` | Proventos por ticker e data |
# MAGIC
# MAGIC O fechamento do Yahoo é ajustado por desdobramentos e grupamentos, mas não por proventos. Por isso o retorno total
# MAGIC soma o provento ao preço do dia: `fator = (fechamento + provento) / fechamento anterior`.

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

from pyspark.sql.types import (
    ArrayType,
    DoubleType,
    LongType,
    MapType,
    StringType,
    StructField,
    StructType,
)

ESQUEMA_YAHOO = StructType(
    [
        StructField(
            "chart",
            StructType(
                [
                    StructField(
                        "result",
                        ArrayType(
                            StructType(
                                [
                                    StructField(
                                        "meta",
                                        StructType(
                                            [
                                                StructField("symbol", StringType()),
                                                StructField("currency", StringType()),
                                                StructField("instrumentType", StringType()),
                                                StructField("longName", StringType()),
                                                StructField("shortName", StringType()),
                                                StructField("exchangeName", StringType()),
                                            ]
                                        ),
                                    ),
                                    StructField("timestamp", ArrayType(LongType())),
                                    StructField(
                                        "events",
                                        StructType(
                                            [
                                                StructField(
                                                    "dividends",
                                                    MapType(
                                                        StringType(),
                                                        StructType(
                                                            [StructField("amount", DoubleType()), StructField("date", LongType())]
                                                        ),
                                                    ),
                                                )
                                            ]
                                        ),
                                    ),
                                    StructField(
                                        "indicators",
                                        StructType(
                                            [
                                                StructField(
                                                    "quote",
                                                    ArrayType(
                                                        StructType(
                                                            [
                                                                StructField("close", ArrayType(DoubleType())),
                                                                StructField("volume", ArrayType(LongType())),
                                                            ]
                                                        )
                                                    ),
                                                )
                                            ]
                                        ),
                                    ),
                                ]
                            )
                        ),
                    )
                ]
            ),
        )
    ]
)

# Datas do pregão no fuso de São Paulo (o Yahoo devolve o horário de abertura em segundos UTC).
def data_sp(coluna):
    return F.to_date(F.from_utc_timestamp(F.timestamp_seconds(coluna), "America/Sao_Paulo"))

# COMMAND ----------

# MAGIC %md
# MAGIC ## Bronze

# COMMAND ----------

arquivos = arquivos_vigentes("cotacoes", r".+\.json")

bruto = com_origem(
    spark.read.option("multiLine", True).schema(ESQUEMA_YAHOO).json([caminho for _, caminho in arquivos]),
    "cotacoes",
).withColumn("resultado", F.col("chart.result")[0])

simbolos = bruto.select(
    F.col("resultado.meta.symbol").alias("simbolo"),
    F.col("resultado.meta.currency").alias("moeda"),
    F.col("resultado.meta.instrumentType").alias("tipo_instrumento"),
    F.col("resultado.meta.longName").alias("nome_longo"),
    F.col("resultado.meta.shortName").alias("nome_curto"),
    F.col("resultado.meta.exchangeName").alias("bolsa"),
    "_coleta_id",
    "_arquivo_origem",
)
gravar(simbolos, "bronze", "yahoo_simbolo", "Metadados de cada símbolo consultado no Yahoo Finance")

cotacoes = (
    bruto.select(
        F.col("resultado.meta.symbol").alias("simbolo"),
        F.col("resultado.timestamp").alias("ts"),
        F.col("resultado.indicators.quote")[0]["close"].alias("fechamento"),
        F.col("resultado.indicators.quote")[0]["volume"].alias("volume"),
        "_coleta_id",
    )
    # arrays_zip usa o nome de cada coluna como nome do campo da struct.
    .select("simbolo", "_coleta_id", F.explode(F.arrays_zip("ts", "fechamento", "volume")).alias("p"))
    .select("simbolo", F.col("p.ts").alias("ts"), F.col("p.fechamento").alias("fechamento"), F.col("p.volume").alias("volume"), "_coleta_id")
)
gravar(cotacoes, "bronze", "yahoo_cotacao", "Fechamento e volume diários por símbolo, como vieram do Yahoo Finance")

proventos = bruto.select(
    F.col("resultado.meta.symbol").alias("simbolo"),
    F.explode(F.map_values("resultado.events.dividends")).alias("d"),
    "_coleta_id",
).select("simbolo", F.col("d.date").alias("ts"), F.col("d.amount").alias("valor"), "_coleta_id")
gravar(proventos, "bronze", "yahoo_provento", "Proventos (dividendos, JCP e rendimentos) por símbolo, como vieram do Yahoo Finance")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Silver
# MAGIC
# MAGIC O ticker é o símbolo sem o sufixo `.SA`; os índices de referência usam o ticker de `config.indices_referencia`
# MAGIC (ex.: `^BVSP` → `IBOV`, `XFIX11.SA` → `IFIX`).

# COMMAND ----------

indices = spark.table(tabela("config", "indices_referencia")).select(
    F.col("simbolo_yahoo").alias("simbolo"), F.col("ticker").alias("ticker_indice")
)


def com_ticker(df):
    return (
        df.join(indices, "simbolo", "left")
        .withColumn("ticker", F.coalesce("ticker_indice", F.regexp_replace("simbolo", r"\.SA$", "")))
        .drop("ticker_indice")
    )


cot = com_ticker(spark.table(tabela("bronze", "yahoo_cotacao"))).filter(
    F.col("fechamento").isNotNull() & (F.col("fechamento") > 0)
)
cot = primeiro_por(
    cot.withColumn("data", data_sp("ts")), ["ticker", "data"], [F.col("_coleta_id").desc(), F.col("ts").desc()]
).select("ticker", "data", F.col("fechamento").cast("decimal(20,6)").alias("fechamento"), "volume")
gravar(cot, "silver", "cotacao_diaria", "Fechamento diário (R$ ou pontos) por ticker; dias sem negociação ficam de fora")

prov = com_ticker(spark.table(tabela("bronze", "yahoo_provento"))).filter(F.col("valor").isNotNull() & (F.col("valor") > 0))
prov = primeiro_por(
    prov.withColumn("data", data_sp("ts")), ["ticker", "data"], [F.col("_coleta_id").desc()]
).select("ticker", "data", F.col("valor").cast("decimal(20,8)").alias("valor"))
gravar(prov, "silver", "provento", "Proventos por ticker e data-com, em R$ por cota ou ação")

meta = com_ticker(spark.table(tabela("bronze", "yahoo_simbolo")))
meta = primeiro_por(meta, ["ticker"], [F.col("_coleta_id").desc()]).select(
    "ticker", "simbolo", "nome_longo", "nome_curto", "tipo_instrumento", "moeda"
)
gravar(meta, "silver", "ativo_negociado", "Ticker negociado com cotação no Yahoo Finance: nome e tipo de instrumento")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Gold

# COMMAND ----------

janela = Window.partitionBy("ticker").orderBy("data")
acumulado = janela.rowsBetween(Window.unboundedPreceding, Window.currentRow)

fato = (
    spark.table(tabela("silver", "cotacao_diaria"))
    .join(spark.table(tabela("silver", "provento")).withColumnRenamed("valor", "provento"), ["ticker", "data"], "left")
    .withColumn("provento", F.coalesce("provento", F.lit(0)).cast("decimal(20,8)"))
    .withColumn("fechamento_anterior", F.lag("fechamento").over(janela))
    .withColumn(
        "fator_retorno_total",
        F.when(
            F.col("fechamento_anterior").isNull(), F.lit(1.0)
        ).otherwise((F.col("fechamento") + F.col("provento")).cast("double") / F.col("fechamento_anterior").cast("double")),
    )
    .withColumn("indice_retorno_total", F.exp(F.sum(F.log("fator_retorno_total")).over(acumulado)))
    .select("ticker", "data", "fechamento", "provento", "volume", "indice_retorno_total")
)
gravar(
    fato,
    "gold",
    "fato_cotacao",
    "Cotação diária por ticker. indice_retorno_total acumula preço e proventos reinvestidos desde o primeiro pregão "
    "da série; a rentabilidade entre duas datas é a razão entre os índices menos 1",
)

gravar(spark.table(tabela("silver", "provento")), "gold", "fato_provento", "Proventos por ticker e data-com, em R$")
