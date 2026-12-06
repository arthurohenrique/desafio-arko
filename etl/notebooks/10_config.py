# Databricks notebook source
# MAGIC %md
# MAGIC # 10 · Config: tabelas de referência curadas
# MAGIC
# MAGIC Carrega os arquivos de `etl/seeds` (enviados pelo coletor para `landing/seeds`) em tabelas do schema `config`.
# MAGIC Usa sempre a coleta mais recente, que corresponde à versão atual do repositório.

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

from pyspark.sql.types import BooleanType, DateType, IntegerType, StringType, StructField, StructType

COLETA_SEEDS = ultima_coleta("seeds")
PASTA_SEEDS = f"{LANDING}/seeds/{COLETA_SEEDS}"
print(f"Seeds da coleta {COLETA_SEEDS}")


def ler_seed(nome: str, esquema: StructType):
    return (
        spark.read.option("header", True)
        .option("encoding", "UTF-8")
        .option("mode", "FAILFAST")  # linha fora do esquema interrompe o Job
        .schema(esquema)
        .csv(f"{PASTA_SEEDS}/{nome}")
    )


# COMMAND ----------

series_sgs = ler_seed(
    "series_sgs.csv",
    StructType(
        [
            StructField("codigo", IntegerType(), False),
            StructField("indice", StringType(), False),
            StructField("nome", StringType(), False),
            StructField("unidade", StringType(), False),
            StructField("periodicidade", StringType(), False),
            StructField("data_inicio", DateType(), False),
        ]
    ),
)
gravar(series_sgs, "config", "series_sgs", "Séries do SGS/BCB usadas como benchmark (CDI, Selic, IPCA)")

# COMMAND ----------

tipos_titulo = ler_seed(
    "titulos_publicos_tipos.csv",
    StructType(
        [
            StructField("tipo_titulo", StringType(), False),
            StructField("indexador", StringType(), False),
            StructField("juros_semestrais", BooleanType(), False),
            StructField("categoria", StringType(), False),
            StructField("ajuste_ano_nome", IntegerType(), False),
            StructField("observacao", StringType(), True),
        ]
    ),
)
gravar(
    tipos_titulo,
    "config",
    "titulos_publicos_tipos",
    "Classificação de cada tipo de título do Tesouro Direto: indexador, cupom e categoria",
)
