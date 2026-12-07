# Databricks notebook source
# MAGIC %md
# MAGIC # 21 · Instituições financeiras (IF.data / Banco Central)
# MAGIC
# MAGIC | Camada | Tabela | Conteúdo |
# MAGIC | --- | --- | --- |
# MAGIC | bronze | `bcb_ifdata_cadastro` | Cadastro do IF.data como veio da API, todos os campos como texto |
# MAGIC | silver | `instituicao_financeira` | Uma linha por instituição: CNPJ base, nome, tipo, segmento prudencial (S1 a S5) |
# MAGIC | gold | `dim_instituicao_financeira` | Instituições com nome normalizado para busca e apelidos populares |
# MAGIC | gold | `emissor_apelido` | Apelido → CNPJ base (ex.: "itau" → Itaú Unibanco), validado contra o IF.data |
# MAGIC
# MAGIC O segmento prudencial é o que define "banco grande" nas regras (parâmetro `segmentos_banco_grande`).

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

from pyspark.sql.types import StringType, StructField, StructType

CAMPOS_IFDATA = [
    "CodInst", "Data", "NomeInstituicao", "DataInicioAtividade", "Tcb", "Td", "Tc", "SegmentoTb", "Atividade",
    "Uf", "Municipio", "Sr", "CodConglomeradoFinanceiro", "CodConglomeradoPrudencial", "CnpjInstituicaoLider",
    "Situacao",
]

# COMMAND ----------

# MAGIC %md
# MAGIC ## Bronze

# COMMAND ----------

linhas = []
for coleta_id, caminho in arquivos_vigentes("bcb_ifdata", r"ifdata_cadastro_\d{6}\.json"):
    for registro in ler_json_texto(caminho)["value"]:
        linhas.append(
            tuple(None if registro.get(c) is None else str(registro.get(c)) for c in CAMPOS_IFDATA)
            + (coleta_id, caminho)
        )

esquema = StructType(
    [StructField(c, StringType()) for c in CAMPOS_IFDATA]
    + [StructField("_coleta_id", StringType()), StructField("_arquivo_origem", StringType())]
)
gravar(spark.createDataFrame(linhas, schema=esquema), "bronze", "bcb_ifdata_cadastro",
       "Cadastro de instituições do IF.data (BCB), todos os campos como texto")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Silver
# MAGIC
# MAGIC Fica o trimestre mais recente de cada instituição. `CodInst` é o CNPJ base (8 dígitos).

# COMMAND ----------

bronze = spark.table(tabela("bronze", "bcb_ifdata_cadastro"))
instituicoes = primeiro_por(
    bronze, ["CodInst"], [F.col("Data").desc(), F.col("_coleta_id").desc()]
).select(
    F.lpad(so_digitos("CodInst"), 8, "0").alias("cnpj_base"),
    F.trim("NomeInstituicao").alias("nome"),
    F.col("SegmentoTb").alias("tipo_instituicao"),
    F.col("Tcb").alias("codigo_tipo"),
    F.expr("nullif(trim(Sr), '')").alias("segmento_prudencial"),
    F.when(F.col("Situacao") == "A", "ATIVA").when(F.col("Situacao") == "I", "INATIVA").otherwise(F.col("Situacao")).alias("situacao"),
    F.col("Uf").alias("uf"),
    F.col("Municipio").alias("municipio"),
    F.col("CodConglomeradoPrudencial").alias("conglomerado_prudencial"),
    F.col("Data").alias("ano_mes_referencia"),
)
gravar(instituicoes, "silver", "instituicao_financeira",
       "Instituições financeiras do IF.data: CNPJ base, tipo e segmento prudencial (S1 a S5) do trimestre mais recente")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Gold

# COMMAND ----------

apelidos = spark.table(tabela("config", "emissores_apelidos")).select(
    normalizar_nome("apelido").alias("apelido"), F.lpad(so_digitos("cnpj_base"), 8, "0").alias("cnpj_base")
)
silver = spark.table(tabela("silver", "instituicao_financeira"))

dim = silver.join(
    apelidos.groupBy("cnpj_base").agg(F.sort_array(F.collect_set("apelido")).alias("apelidos")), "cnpj_base", "left"
).select(
    "cnpj_base",
    "nome",
    normalizar_nome("nome").alias("nome_normalizado"),
    F.coalesce("apelidos", F.array().cast("array<string>")).alias("apelidos"),
    "tipo_instituicao",
    "segmento_prudencial",
    "situacao",
    "uf",
    "conglomerado_prudencial",
    "ano_mes_referencia",
)
gravar(dim, "gold", "dim_instituicao_financeira",
       "Instituições financeiras para identificar o emissor de CDB/LCI/LCA e o administrador de fundos")

emissor_apelido = apelidos.join(silver.select("cnpj_base", "nome", "segmento_prudencial"), "cnpj_base", "inner")
gravar(emissor_apelido, "gold", "emissor_apelido",
       "Apelido popular → instituição (só apelidos cujo CNPJ base existe no IF.data)")
