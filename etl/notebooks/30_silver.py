# Databricks notebook source
# MAGIC %md
# MAGIC # 30 · Silver: tipos corretos e sem duplicidade
# MAGIC
# MAGIC Converte texto em data e número e remove duplicidades entre coletas. Quando a mesma chave aparece em mais de
# MAGIC uma coleta, fica o valor da coleta mais recente (o id da coleta é um timestamp UTC, então a ordem alfabética é
# MAGIC a ordem no tempo).
# MAGIC
# MAGIC Valores que não puderem ser convertidos viram nulo aqui, e o notebook de qualidade conta quantos são.

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

from pyspark.sql import Window


def mais_recente_por(df, chaves: list[str]):
    """Mantém uma linha por chave: a da coleta mais recente."""
    janela = Window.partitionBy(*chaves).orderBy(F.col("_coleta_id").desc())
    return df.withColumn("_ordem", F.row_number().over(janela)).filter("_ordem = 1").drop("_ordem")


def numero_br(coluna: str, precisao: int = 20, escala: int = 6):
    """Converte texto com vírgula decimal (ex.: '20345,49') em decimal. Texto inválido vira nulo."""
    return F.expr(f"try_cast(replace({coluna}, ',', '.') AS DECIMAL({precisao},{escala}))")


def data_br(coluna: str):
    """Converte 'dd/MM/yyyy' em data. Texto inválido vira nulo."""
    return F.expr(f"try_to_date({coluna}, 'dd/MM/yyyy')")


# COMMAND ----------

# MAGIC %md
# MAGIC ## Séries do SGS

# COMMAND ----------

series = spark.table(tabela("config", "series_sgs")).select(
    F.col("codigo").alias("codigo_serie"), "indice", "unidade", "periodicidade"
)

sgs = (
    spark.table(tabela("bronze", "sgs_serie"))
    .select(
        F.expr("try_cast(codigo_serie AS INT)").alias("codigo_serie"),
        data_br("data").alias("data"),
        # O SGS usa ponto como separador decimal.
        F.expr("try_cast(valor AS DECIMAL(20,10))").alias("valor"),
        "_coleta_id",
    )
    .join(series, "codigo_serie", "left")
)
sgs = mais_recente_por(sgs, ["codigo_serie", "data"])

gravar(
    sgs.select("codigo_serie", "indice", "unidade", "periodicidade", "data", "valor", "_coleta_id"),
    "silver",
    "sgs_serie",
    "Séries do SGS/BCB tratadas: um valor por série e data, em percentual do período",
)

# COMMAND ----------

# MAGIC %md
# MAGIC ## Tesouro Direto

# COMMAND ----------

tesouro = spark.table(tabela("bronze", "tesouro_preco_taxa")).select(
    F.trim("tipo_titulo").alias("tipo_titulo"),
    data_br("data_vencimento").alias("data_vencimento"),
    data_br("data_base").alias("data_base"),
    numero_br("taxa_compra_manha", 10, 4).alias("taxa_compra"),
    numero_br("taxa_venda_manha", 10, 4).alias("taxa_venda"),
    numero_br("pu_compra_manha").alias("pu_compra"),
    numero_br("pu_venda_manha").alias("pu_venda"),
    numero_br("pu_base_manha").alias("pu_base"),
    "_coleta_id",
)
tesouro = mais_recente_por(tesouro, ["tipo_titulo", "data_vencimento", "data_base"])

gravar(
    tesouro,
    "silver",
    "tesouro_preco_taxa",
    "Preços (R$) e taxas (% ao ano) do Tesouro Direto: uma linha por título e data",
)
