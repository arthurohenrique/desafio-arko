# Databricks notebook source
# MAGIC %md
# MAGIC # 20 · Bronze: arquivos brutos em tabelas Delta
# MAGIC
# MAGIC Lê **todas** as coletas do Volume de landing e grava o conteúdo sem tratamento: todos os campos como texto,
# MAGIC mais o arquivo de origem e o id da coleta. A deduplicação entre coletas acontece na silver.
# MAGIC
# MAGIC Só muda o nome das colunas quando o nome original tem espaços, que o Delta não aceita.

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

from pyspark.sql.types import ArrayType, LongType, StringType, StructField, StructType

# COMMAND ----------

# MAGIC %md
# MAGIC ## Manifestos das coletas

# COMMAND ----------

esquema_manifesto = StructType(
    [
        StructField("fonte", StringType()),
        StructField("coleta_id", StringType()),
        StructField("coletado_em", StringType()),
        StructField(
            "arquivos",
            ArrayType(
                StructType(
                    [
                        StructField("nome", StringType()),
                        StructField("url", StringType()),
                        StructField("bytes", LongType()),
                        StructField("sha256", StringType()),
                        StructField("caminho_volume", StringType()),
                    ]
                )
            ),
        ),
    ]
)

manifestos = (
    spark.read.option("multiLine", True)
    .schema(esquema_manifesto)
    # O nome não começa com "_": o Spark ignora arquivos com esse prefixo ao listar pastas.
    .json(f"{LANDING}/*/*/manifesto.json")
    .select("fonte", "coleta_id", "coletado_em", F.explode("arquivos").alias("arquivo"))
    .select("fonte", "coleta_id", "coletado_em", "arquivo.*")
)
gravar(manifestos, "bronze", "coleta_manifesto", "Um registro por arquivo coletado: fonte, URL, tamanho e hash")

# COMMAND ----------

# MAGIC %md
# MAGIC ## SGS / Banco Central
# MAGIC
# MAGIC Cada arquivo é um JSON com uma lista de `{"data": "dd/MM/yyyy", "valor": "..."}`. O código da série vem do nome
# MAGIC do arquivo (`sgs_<codigo>_<inicio>_<fim>.json`).

# COMMAND ----------

sgs = (
    spark.read.option("multiLine", True)
    .schema(StructType([StructField("data", StringType()), StructField("valor", StringType())]))
    .json(f"{LANDING}/sgs/*/sgs_*.json")
)
sgs = com_origem(sgs, "sgs").withColumn(
    "codigo_serie", F.regexp_extract("_arquivo_origem", r"sgs_(\d+)_\d{8}_\d{8}\.json$", 1)
)
gravar(
    sgs.select("codigo_serie", "data", "valor", "_coleta_id", "_arquivo_origem"),
    "bronze",
    "sgs_serie",
    "Valores brutos das séries do SGS/BCB, como texto, de todas as coletas",
)

# COMMAND ----------

# MAGIC %md
# MAGIC ## Tesouro Direto
# MAGIC
# MAGIC CSV com `;` como separador e vírgula decimal. Se o cabeçalho mudar, o notebook para com erro, em vez de
# MAGIC gravar colunas trocadas.

# COMMAND ----------

CABECALHO_TESOURO = {
    "Tipo Titulo": "tipo_titulo",
    "Data Vencimento": "data_vencimento",
    "Data Base": "data_base",
    "Taxa Compra Manha": "taxa_compra_manha",
    "Taxa Venda Manha": "taxa_venda_manha",
    "PU Compra Manha": "pu_compra_manha",
    "PU Venda Manha": "pu_venda_manha",
    "PU Base Manha": "pu_base_manha",
}

tesouro = (
    spark.read.option("header", True)
    .option("sep", ";")
    .option("encoding", "UTF-8")
    .option("inferSchema", False)
    .csv(f"{LANDING}/tesouro/*/PrecoTaxaTesouroDireto.csv")
)

if tesouro.columns != list(CABECALHO_TESOURO):
    raise ValueError(
        "O layout do arquivo do Tesouro mudou. "
        f"Esperado: {list(CABECALHO_TESOURO)}. Encontrado: {tesouro.columns}."
    )

tesouro = com_origem(tesouro, "tesouro")
tesouro = tesouro.select(
    *[F.col(f"`{original}`").alias(novo) for original, novo in CABECALHO_TESOURO.items()],
    "_coleta_id",
    "_arquivo_origem",
)
gravar(tesouro, "bronze", "tesouro_preco_taxa", "Preços e taxas brutos do Tesouro Direto, como texto, de todas as coletas")
