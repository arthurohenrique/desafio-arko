# Databricks notebook source
# MAGIC %md
# MAGIC # Funções comuns do ETL
# MAGIC
# MAGIC Incluído pelos outros notebooks com `%run ./_comum`. Lê os parâmetros do Job e define caminhos e funções
# MAGIC usadas em mais de uma camada.

# COMMAND ----------

import re

from pyspark.sql import DataFrame
from pyspark.sql import functions as F

dbutils.widgets.text("catalogo", "arko")
dbutils.widgets.text("execucao_id", "manual")

CATALOGO = dbutils.widgets.get("catalogo")
EXECUCAO_ID = dbutils.widgets.get("execucao_id")

# O nome do catálogo entra em comandos SQL; só aceita identificadores simples.
if not re.fullmatch(r"[a-z_][a-z0-9_]*", CATALOGO):
    raise ValueError(f"Nome de catálogo inválido: {CATALOGO!r}")

LANDING = f"/Volumes/{CATALOGO}/bronze/landing"


def tabela(schema: str, nome: str) -> str:
    """Nome completo de uma tabela no catálogo do ETL."""
    return f"{CATALOGO}.{schema}.{nome}"


def coletas(fonte: str) -> list[str]:
    """Ids das coletas enviadas para uma fonte, do mais antigo ao mais recente."""
    try:
        pastas = dbutils.fs.ls(f"{LANDING}/{fonte}/")
    except Exception as erro:  # pasta ainda não existe
        raise RuntimeError(f"Nenhuma coleta encontrada para a fonte '{fonte}' em {LANDING}. Rode a coleta antes.") from erro
    return sorted(p.name.rstrip("/") for p in pastas if p.isDir())


def ultima_coleta(fonte: str) -> str:
    ids = coletas(fonte)
    if not ids:
        raise RuntimeError(f"Nenhuma coleta encontrada para a fonte '{fonte}'.")
    return ids[-1]


def com_origem(df: DataFrame, fonte: str) -> DataFrame:
    """Acrescenta o arquivo de origem e o id da coleta, extraídos do caminho no Volume."""
    caminho = F.col("_metadata.file_path")
    return df.withColumn("_arquivo_origem", caminho).withColumn(
        "_coleta_id", F.regexp_extract(caminho, rf"/{fonte}/([^/]+)/", 1)
    )


def gravar(df: DataFrame, schema: str, nome: str, comentario: str | None = None) -> int:
    """Sobrescreve a tabela Delta (idempotente) e devolve o número de linhas gravadas."""
    nome_completo = tabela(schema, nome)
    df.write.mode("overwrite").option("overwriteSchema", "true").saveAsTable(nome_completo)
    if comentario:
        texto = comentario.replace("\\", "\\\\").replace("'", "\\'")
        spark.sql(f"COMMENT ON TABLE {nome_completo} IS '{texto}'")
    linhas = spark.table(nome_completo).count()
    print(f"{nome_completo}: {linhas:,} linhas")
    return linhas
