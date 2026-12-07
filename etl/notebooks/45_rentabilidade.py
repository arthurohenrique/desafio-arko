# Databricks notebook source
# MAGIC %md
# MAGIC # 45 · Rentabilidade, gráfico e dividend yield
# MAGIC
# MAGIC Junta todas as classes com histórico numa forma só, para a aplicação ler sem cálculo pesado.
# MAGIC
# MAGIC | Tabela | Grão | Conteúdo |
# MAGIC | --- | --- | --- |
# MAGIC | `gold.serie_mensal` | ativo × mês | Valor do ativo (cota, PU ou índice de retorno total) e do benchmark no fim de cada mês, 40 meses |
# MAGIC | `gold.rentabilidade_janela` | ativo × janela | Rentabilidade de 12, 24 e 36 meses do ativo e do benchmark, e o % do benchmark |
# MAGIC | `gold.dy_12m` | ticker | Proventos dos últimos 12 meses sobre o último preço |
# MAGIC
# MAGIC **Benchmark por classe:** `config.benchmarks` (fundos e Tesouro pós/pré → CDI, Tesouro IPCA+ → IPCA,
# MAGIC FII → IFIX, ação → Ibovespa).
# MAGIC
# MAGIC **Valor do ativo:** fundo = cota; título público = PU base; FII e ação = índice de retorno total (preço com proventos
# MAGIC reinvestidos). O gráfico da aplicação divide cada ponto pelo primeiro ponto da janela (base 100).

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

MESES = 40  # o IPCA sai com cerca de 2 meses de atraso; 40 meses garantem a janela de 36 com benchmark
JANELAS = [12, 24, 36]
inicio_serie = F.add_months(F.last_day(F.current_date()), -MESES)


def ultimo_do_mes(df, chaves, coluna_data, colunas):
    """Último registro de cada mês por chave."""
    return primeiro_por(df.withColumn("mes", F.last_day(coluna_data)), chaves + ["mes"], [F.col(coluna_data).desc()]).select(
        *chaves, "mes", F.col(coluna_data).alias("data"), *colunas
    )


# COMMAND ----------

# MAGIC %md
# MAGIC ## Séries mensais dos ativos

# COMMAND ----------

benchmarks = spark.table(tabela("config", "benchmarks"))

BENCHMARK_FUNDO = benchmarks.filter("classe = 'FUNDO'").first()["benchmark"]
fundos = ultimo_do_mes(
    spark.table(tabela("gold", "fato_fundo_cota_mensal")).withColumnRenamed("cnpj", "id_ativo"),
    ["id_ativo"], "data", [F.col("cota").cast("double").alias("valor_ativo")],
).withColumn("tipo_ativo", F.lit("FUNDO")).withColumn("benchmark", F.lit(BENCHMARK_FUNDO))

dim_titulo = spark.table(tabela("gold", "dim_titulo_publico")).select("id_titulo", "indexador")
titulos = ultimo_do_mes(
    spark.table(tabela("gold", "fato_titulo_preco")).filter(F.col("data") >= inicio_serie).withColumnRenamed("id_titulo", "id_ativo"),
    ["id_ativo"], "data", [F.col("pu_base").cast("double").alias("valor_ativo")],
).join(dim_titulo.withColumnRenamed("id_titulo", "id_ativo"), "id_ativo").join(
    benchmarks.filter("classe = 'TITULO_PUBLICO'").select("indexador", "benchmark"), "indexador"
).drop("indexador").withColumn("tipo_ativo", F.lit("TITULO_PUBLICO"))

tickers = (
    spark.table(tabela("gold", "dim_fii")).select("ticker", F.lit("FII").alias("tipo_ativo"))
    .unionByName(spark.table(tabela("gold", "dim_acao")).select("ticker", F.lit("ACAO").alias("tipo_ativo")))
    .dropDuplicates(["ticker"])
)
cotacoes = ultimo_do_mes(
    spark.table(tabela("gold", "fato_cotacao")).filter(F.col("data") >= inicio_serie),
    ["ticker"], "data", [F.col("indice_retorno_total").alias("valor_ativo")],
).join(tickers, "ticker").join(
    benchmarks.filter("classe IN ('FII', 'ACAO')").select(F.col("classe").alias("tipo_ativo"), "benchmark"), "tipo_ativo"
).withColumnRenamed("ticker", "id_ativo")

ativos = (
    fundos.select("tipo_ativo", "id_ativo", "benchmark", "mes", "data", "valor_ativo")
    .unionByName(titulos.select("tipo_ativo", "id_ativo", "benchmark", "mes", "data", "valor_ativo"))
    .unionByName(cotacoes.select("tipo_ativo", "id_ativo", "benchmark", "mes", "data", "valor_ativo"))
    .filter(F.col("mes") >= inicio_serie)
)

# COMMAND ----------

# MAGIC %md
# MAGIC ## Séries mensais dos benchmarks

# COMMAND ----------

bench_sgs = ultimo_do_mes(
    spark.table(tabela("gold", "fato_benchmark")).withColumnRenamed("indice", "benchmark"),
    ["benchmark"], "data", [F.col("indice_acumulado").alias("valor_benchmark")],
)
bench_cotacao = ultimo_do_mes(
    spark.table(tabela("gold", "fato_cotacao"))
    .join(benchmarks.filter("fonte_benchmark = 'cotacao'").select(F.col("benchmark").alias("ticker")).distinct(), "ticker")
    .withColumnRenamed("ticker", "benchmark"),
    ["benchmark"], "data", [F.col("indice_retorno_total").alias("valor_benchmark")],
)
bench = bench_sgs.unionByName(bench_cotacao).select("benchmark", "mes", F.col("data").alias("data_benchmark"), "valor_benchmark")

serie = ativos.join(bench, ["benchmark", "mes"], "left").select(
    "tipo_ativo", "id_ativo", "benchmark", "mes", F.col("data").alias("data_ativo"), "valor_ativo", "data_benchmark", "valor_benchmark"
)
gravar(serie, "gold", "serie_mensal",
       "Valor do ativo e do benchmark no fim de cada mês (40 meses), para o gráfico de rentabilidade")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Rentabilidade por janela
# MAGIC
# MAGIC O fim da janela é o último mês com valor do ativo e do benchmark. O início é o mesmo mês, `janela` meses antes;
# MAGIC se o ativo não tem valor nesse mês, a janela fica de fora (não há histórico suficiente).

# COMMAND ----------

completa = spark.table(tabela("gold", "serie_mensal")).filter("valor_ativo IS NOT NULL AND valor_benchmark IS NOT NULL")
fim = primeiro_por(completa, ["tipo_ativo", "id_ativo"], [F.col("mes").desc()]).select(
    "tipo_ativo", "id_ativo", "benchmark",
    F.col("mes").alias("mes_fim"), F.col("data_ativo").alias("data_fim"),
    F.col("valor_ativo").alias("ativo_fim"), F.col("valor_benchmark").alias("bench_fim"),
)
janelas = spark.createDataFrame([(j,) for j in JANELAS], "janela_meses int")
inicio = completa.select(
    "tipo_ativo", "id_ativo", F.col("mes").alias("mes_inicio"), F.col("data_ativo").alias("data_inicio"),
    F.col("valor_ativo").alias("ativo_inicio"), F.col("valor_benchmark").alias("bench_inicio"),
)
rentabilidade = (
    fim.crossJoin(janelas)
    .withColumn("mes_inicio", F.last_day(F.add_months("mes_fim", -F.col("janela_meses"))))
    .join(inicio, ["tipo_ativo", "id_ativo", "mes_inicio"], "inner")
    .select(
        "tipo_ativo", "id_ativo", "janela_meses", "benchmark", "data_inicio", "data_fim",
        F.round(F.col("ativo_fim") / F.col("ativo_inicio") - 1, 6).alias("rentabilidade"),
        F.round(F.col("bench_fim") / F.col("bench_inicio") - 1, 6).alias("rentabilidade_benchmark"),
    )
    .withColumn(
        "pct_do_benchmark",
        F.round(F.col("rentabilidade") / F.when(F.col("rentabilidade_benchmark") > 0, F.col("rentabilidade_benchmark")) * 100, 2),
    )
)
gravar(rentabilidade, "gold", "rentabilidade_janela",
       "Rentabilidade de 12, 24 e 36 meses do ativo e do benchmark. pct_do_benchmark = rentabilidade / rentabilidade do benchmark × 100")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Dividend yield de 12 meses
# MAGIC
# MAGIC Soma dos proventos com data-com nos 12 meses até o último pregão, dividida pelo último preço.

# COMMAND ----------

ultimo_preco = primeiro_por(spark.table(tabela("gold", "fato_cotacao")), ["ticker"], [F.col("data").desc()]).select(
    "ticker", F.col("data").alias("data_preco"), F.col("fechamento").alias("preco")
)
proventos_12m = (
    spark.table(tabela("gold", "fato_provento"))
    .join(ultimo_preco, "ticker")
    .filter((F.col("data") > F.add_months("data_preco", -12)) & (F.col("data") <= F.col("data_preco")))
    .groupBy("ticker")
    .agg(F.sum("valor").alias("proventos_12m"), F.count("*").alias("pagamentos_12m"))
)
dy = (
    tickers.join(ultimo_preco, "ticker")
    .join(proventos_12m, "ticker", "left")
    .select(
        "ticker",
        "tipo_ativo",
        "data_preco",
        "preco",
        F.coalesce("proventos_12m", F.lit(0)).alias("proventos_12m"),
        F.coalesce("pagamentos_12m", F.lit(0)).alias("pagamentos_12m"),
        F.round((F.coalesce("proventos_12m", F.lit(0)) / F.col("preco")).cast("double"), 6).alias("dy_12m"),
    )
)
gravar(dy, "gold", "dy_12m", "Dividend yield de 12 meses por ticker: proventos com data-com nos últimos 12 meses / último preço")
