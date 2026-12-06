# Databricks notebook source
# MAGIC %md
# MAGIC # 50 · Qualidade dos dados
# MAGIC
# MAGIC Roda as checagens, grava o resultado em `ops.dq_resultados` (uma linha por checagem e execução) e **falha o Job**
# MAGIC se alguma checagem de severidade `falha` não passar. Checagens de severidade `aviso` só ficam registradas.
# MAGIC
# MAGIC | Checagem | O que procura |
# MAGIC | --- | --- |
# MAGIC | Duplicidade | Mais de uma linha para a mesma chave na silver |
# MAGIC | Buraco no histórico | Intervalo entre datas consecutivas maior que o esperado |
# MAGIC | Valor nulo ou zerado | Taxa ou preço ausente, zerado ou que não pôde ser convertido |
# MAGIC | Salto anormal | Variação diária de preço acima do limite |
# MAGIC | Frescor | Última data muito antiga |
# MAGIC | Referência faltando | Tipo de título sem classificação em `config` |
# MAGIC | Tabela vazia | Tabela gold sem linhas |

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

from datetime import datetime, timezone

from pyspark.sql import Window
from pyspark.sql.types import LongType, StringType, StructField, StructType, TimestampType

# Limites das checagens. Ficam aqui, num só lugar, para facilitar ajuste.
MAX_DIAS_ENTRE_DIAS_UTEIS = 5  # o maior intervalo normal é o Carnaval: sexta-feira → quarta-feira
MAX_MESES_ENTRE_MESES = 1
MAX_DIAS_TESOURO = 7  # o arquivo do Tesouro tem dias isolados sem publicação
SALTO_MAXIMO_PU = 0.15  # 15% de variação de um dia para o outro
MAX_DIAS_SEM_DADO_DIARIO = 7
MAX_DIAS_SEM_DADO_MENSAL = 75  # o IPCA sai por volta do dia 10 do mês seguinte

resultados: list[dict] = []


def registrar(tabela_alvo: str, checagem: str, severidade: str, ocorrencias: int, detalhe: str = "") -> None:
    resultados.append(
        {
            "tabela": tabela_alvo,
            "checagem": checagem,
            "severidade": severidade,
            "status": "ok" if ocorrencias == 0 else "falhou",
            "qtd_ocorrencias": int(ocorrencias),
            "detalhe": detalhe[:2000],
        }
    )
    marca = "ok    " if ocorrencias == 0 else f"{severidade.upper():6}"
    print(f"[{marca}] {tabela_alvo} · {checagem}: {ocorrencias} {detalhe[:200]}")


def exemplos(df, colunas: list[str], limite: int = 5) -> str:
    linhas = df.select(*colunas).limit(limite).collect()
    return "; ".join(", ".join(f"{c}={linha[c]}" for c in colunas) for linha in linhas)


def duplicidade(nome_tabela: str, chaves: list[str]) -> None:
    dup = spark.table(nome_tabela).groupBy(*chaves).count().filter("count > 1")
    registrar(nome_tabela, f"duplicidade ({', '.join(chaves)})", "falha", dup.count(), exemplos(dup, chaves))


def intervalos(df, particao: list[str], coluna_data: str):
    """Acrescenta a data anterior de cada linha dentro da partição."""
    janela = Window.partitionBy(*particao).orderBy(coluna_data)
    return df.withColumn("data_anterior", F.lag(coluna_data).over(janela)).filter("data_anterior IS NOT NULL")


# COMMAND ----------

# MAGIC %md
# MAGIC ## SGS

# COMMAND ----------

T_SGS = tabela("silver", "sgs_serie")
sgs = spark.table(T_SGS)

duplicidade(T_SGS, ["codigo_serie", "data"])

sem_indice = sgs.filter("indice IS NULL").select("codigo_serie").distinct()
registrar(T_SGS, "série sem cadastro em config.series_sgs", "falha", sem_indice.count(), exemplos(sem_indice, ["codigo_serie"]))

nulos = sgs.filter("valor IS NULL OR data IS NULL")
registrar(T_SGS, "valor ou data nulo/inválido", "falha", nulos.count(), exemplos(nulos, ["indice", "data", "valor"]))

# CDI e Selic diários nunca são zero nem negativos. O IPCA pode ser negativo (deflação), então fica de fora.
nao_positivos = sgs.filter("periodicidade = 'diaria' AND valor <= 0")
registrar(T_SGS, "taxa diária zerada ou negativa", "falha", nao_positivos.count(), exemplos(nao_positivos, ["indice", "data", "valor"]))

diarias = intervalos(sgs.filter("periodicidade = 'diaria' AND data IS NOT NULL"), ["indice"], "data").withColumn(
    "dias", F.datediff("data", "data_anterior")
)
buracos_diarios = diarias.filter(F.col("dias") > MAX_DIAS_ENTRE_DIAS_UTEIS)
registrar(
    T_SGS,
    f"buraco no histórico diário (> {MAX_DIAS_ENTRE_DIAS_UTEIS} dias corridos)",
    "falha",
    buracos_diarios.count(),
    exemplos(buracos_diarios, ["indice", "data_anterior", "data"]),
)

mensais = intervalos(sgs.filter("periodicidade = 'mensal' AND data IS NOT NULL"), ["indice"], "data").withColumn(
    "meses", F.months_between("data", "data_anterior")
)
buracos_mensais = mensais.filter(F.col("meses") > MAX_MESES_ENTRE_MESES)
registrar(
    T_SGS,
    "buraco no histórico mensal (mês faltando)",
    "falha",
    buracos_mensais.count(),
    exemplos(buracos_mensais, ["indice", "data_anterior", "data"]),
)

ultimas = sgs.groupBy("indice", "periodicidade").agg(F.max("data").alias("ultima_data")).withColumn(
    "dias_sem_dado", F.datediff(F.current_date(), "ultima_data")
)
desatualizadas = ultimas.filter(
    ((F.col("periodicidade") == "diaria") & (F.col("dias_sem_dado") > MAX_DIAS_SEM_DADO_DIARIO))
    | ((F.col("periodicidade") == "mensal") & (F.col("dias_sem_dado") > MAX_DIAS_SEM_DADO_MENSAL))
)
registrar(T_SGS, "frescor (última data muito antiga)", "aviso", desatualizadas.count(), exemplos(desatualizadas, ["indice", "ultima_data"]))

# COMMAND ----------

# MAGIC %md
# MAGIC ## Tesouro Direto

# COMMAND ----------

T_TES = tabela("silver", "tesouro_preco_taxa")
tesouro = spark.table(T_TES)

duplicidade(T_TES, ["tipo_titulo", "data_vencimento", "data_base"])

datas_invalidas = tesouro.filter("data_base IS NULL OR data_vencimento IS NULL")
registrar(T_TES, "data nula/inválida", "falha", datas_invalidas.count(), exemplos(datas_invalidas, ["tipo_titulo", "data_vencimento", "data_base"]))

pu_zerado = tesouro.filter("pu_base IS NULL OR pu_base <= 0")
registrar(
    T_TES,
    "preço unitário nulo ou zerado (fica fora do gold)",
    "aviso",
    pu_zerado.count(),
    exemplos(pu_zerado, ["tipo_titulo", "data_vencimento", "data_base", "pu_base"]),
)

sem_tipo = tesouro.join(spark.table(tabela("config", "titulos_publicos_tipos")), "tipo_titulo", "left_anti").select("tipo_titulo").distinct()
registrar(T_TES, "tipo de título sem classificação em config.titulos_publicos_tipos", "falha", sem_tipo.count(), exemplos(sem_tipo, ["tipo_titulo"]))

# COMMAND ----------

T_FATO = tabela("gold", "fato_titulo_preco")
fato = spark.table(T_FATO)

com_anterior = intervalos(fato, ["id_titulo"], "data")
janela_titulo = Window.partitionBy("id_titulo").orderBy("data")
saltos = (
    fato.withColumn("pu_anterior", F.lag("pu_base").over(janela_titulo))
    .withColumn("variacao", F.abs(F.col("pu_base") / F.col("pu_anterior") - 1))
    .filter(F.col("variacao") > SALTO_MAXIMO_PU)
)
registrar(
    T_FATO,
    f"salto de preço acima de {SALTO_MAXIMO_PU:.0%} em um dia",
    "aviso",
    saltos.count(),
    exemplos(saltos, ["id_titulo", "data", "pu_anterior", "pu_base"]),
)

buracos_tesouro = com_anterior.withColumn("dias", F.datediff("data", "data_anterior")).filter(F.col("dias") > MAX_DIAS_TESOURO)
registrar(
    T_FATO,
    f"buraco no histórico de preço (> {MAX_DIAS_TESOURO} dias corridos)",
    "aviso",
    buracos_tesouro.count(),
    exemplos(buracos_tesouro, ["id_titulo", "data_anterior", "data"]),
)

# COMMAND ----------

# MAGIC %md
# MAGIC ## Tabelas não vazias

# COMMAND ----------

for schema, nome in (
    ("bronze", "coleta_manifesto"),
    ("gold", "fato_benchmark"),
    ("gold", "dim_titulo_publico"),
    ("gold", "fato_titulo_preco"),
):
    linhas = spark.table(tabela(schema, nome)).count()
    registrar(tabela(schema, nome), "tabela vazia", "falha", 1 if linhas == 0 else 0, f"{linhas} linhas")

for indice in ("CDI", "SELIC", "IPCA"):
    linhas = spark.table(tabela("gold", "fato_benchmark")).filter(F.col("indice") == indice).count()
    registrar(tabela("gold", "fato_benchmark"), f"benchmark {indice} vazio", "falha", 1 if linhas == 0 else 0, f"{linhas} linhas")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Grava o resultado e decide se o Job passa

# COMMAND ----------

ESQUEMA_DQ = StructType(
    [
        StructField("execucao_id", StringType(), False),
        StructField("executado_em", TimestampType(), False),
        StructField("tabela", StringType(), False),
        StructField("checagem", StringType(), False),
        StructField("severidade", StringType(), False),
        StructField("status", StringType(), False),
        StructField("qtd_ocorrencias", LongType(), False),
        StructField("detalhe", StringType(), True),
    ]
)

agora = datetime.now(timezone.utc)
linhas = [
    (EXECUCAO_ID, agora, r["tabela"], r["checagem"], r["severidade"], r["status"], r["qtd_ocorrencias"], r["detalhe"])
    for r in resultados
]
(
    spark.createDataFrame(linhas, schema=ESQUEMA_DQ)
    .write.mode("append")
    .saveAsTable(tabela("ops", "dq_resultados"))
)

falhas = [r for r in resultados if r["severidade"] == "falha" and r["status"] == "falhou"]
avisos = [r for r in resultados if r["severidade"] == "aviso" and r["status"] == "falhou"]
print(f"{len(resultados)} checagens: {len(falhas)} falha(s), {len(avisos)} aviso(s).")

if falhas:
    raise RuntimeError(
        "Checagens de qualidade falharam: "
        + "; ".join(f"{r['tabela']} · {r['checagem']} ({r['qtd_ocorrencias']})" for r in falhas)
    )
