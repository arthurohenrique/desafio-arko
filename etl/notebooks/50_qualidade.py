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
# MAGIC | Referência faltando | Tipo de título sem classificação; apelido de banco sem instituição; regra com parâmetro inexistente |
# MAGIC | Mês faltando | Mês sem informe diário de fundos nos 36 meses anteriores |
# MAGIC | Sem cotação | FII ou ação sem preço no Yahoo |
# MAGIC | Tabela vazia | Tabela gold ou de config sem linhas |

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
# MAGIC ## Config: regras e parâmetros

# COMMAND ----------

T_REGRAS = tabela("config", "regras")
chaves_param = {linha["chave"] for linha in spark.table(tabela("config", "parametros")).select("chave").collect()}
usados = set()
for linha in spark.table(T_REGRAS).collect():
    texto_regra = " ".join(str(linha[c] or "") for c in ("aplica_se", "passa", "mensagem_ok", "mensagem_falha", "alternativa"))
    usados |= {re.sub(r"_fmt$", "", p) for p in re.findall(r"param\.([a-z0-9_]+)", texto_regra)}
sem_param = sorted(usados - chaves_param)
registrar(T_REGRAS, "regra usa parâmetro inexistente em config.parametros", "falha", len(sem_param), ", ".join(sem_param))

# COMMAND ----------

# MAGIC %md
# MAGIC ## Instituições financeiras

# COMMAND ----------

T_INST = tabela("silver", "instituicao_financeira")
duplicidade(T_INST, ["cnpj_base"])
apelido_orfao = (
    spark.table(tabela("config", "emissores_apelidos"))
    .withColumn("cnpj_base", F.lpad(so_digitos("cnpj_base"), 8, "0"))
    .join(spark.table(T_INST).select("cnpj_base"), "cnpj_base", "left_anti")
)
registrar(tabela("config", "emissores_apelidos"), "apelido cujo CNPJ base não está no IF.data", "falha",
          apelido_orfao.count(), exemplos(apelido_orfao, ["apelido", "cnpj_base"]))
sem_segmento = spark.table(T_INST).filter("situacao = 'ATIVA' AND segmento_prudencial IS NULL")
registrar(T_INST, "instituição ativa sem segmento prudencial", "aviso", sem_segmento.count(), exemplos(sem_segmento, ["cnpj_base", "nome"]))

# COMMAND ----------

# MAGIC %md
# MAGIC ## Fundos

# COMMAND ----------

T_COTA = tabela("silver", "fundo_cota_diaria")
duplicidade(T_COTA, ["cnpj", "data"])
cota_zerada = spark.table(T_COTA).filter("cota IS NULL OR cota <= 0")
registrar(T_COTA, "cota nula ou zerada (fica fora do gold)", "aviso", cota_zerada.count(), exemplos(cota_zerada, ["cnpj", "data", "cota"]))

meses_presentes = {r["mes"] for r in spark.table(T_COTA).select(F.date_format("data", "yyyy-MM").alias("mes")).distinct().collect()}
mes_atual = datetime.now(timezone.utc).date().replace(day=1)
esperados = []
ano, mes = mes_atual.year, mes_atual.month
for _ in range(36):  # o mês corrente pode ainda não ter sido publicado; confere os 36 anteriores
    ano, mes = (ano, mes - 1) if mes > 1 else (ano - 1, 12)
    esperados.append(f"{ano}-{mes:02d}")
faltando = sorted(set(esperados) - meses_presentes)
registrar(T_COTA, "mês faltando no informe diário (36 meses anteriores)", "falha", len(faltando), ", ".join(faltando))

T_DIM_FUNDO = tabela("gold", "dim_fundo")
sem_prazo = spark.table(T_DIM_FUNDO).filter("dias_resgate IS NULL AND tipo_fundo = 'FIF' AND NOT exclusivo")
registrar(T_DIM_FUNDO, "fundo aberto ao público sem prazo de resgate no extrato", "aviso", sem_prazo.count(), exemplos(sem_prazo, ["cnpj", "nome"]))
duplicidade(T_DIM_FUNDO, ["cnpj"])

T_COTA_MENSAL = tabela("gold", "fato_fundo_cota_mensal")
janela_fundo = Window.partitionBy("cnpj").orderBy("mes")
saltos_fundo = (
    spark.table(T_COTA_MENSAL)
    .withColumn("cota_anterior", F.lag("cota").over(janela_fundo))
    .filter(F.abs(F.col("cota") / F.col("cota_anterior") - 1) > 0.5)
)
registrar(T_COTA_MENSAL, "cota variou mais de 50% em um mês", "aviso", saltos_fundo.count(), exemplos(saltos_fundo, ["cnpj", "mes", "cota_anterior", "cota"]))

# COMMAND ----------

# MAGIC %md
# MAGIC ## FIIs, ações e cotações

# COMMAND ----------

T_FII = tabela("gold", "dim_fii")
duplicidade(T_FII, ["ticker"])
tijolo_sem_imovel = spark.table(T_FII).filter("tipo = 'TIJOLO' AND n_imoveis = 0")
registrar(T_FII, "FII de tijolo sem imóvel no informe trimestral", "aviso", tijolo_sem_imovel.count(), exemplos(tijolo_sem_imovel, ["ticker", "nome"]))

T_ACAO = tabela("gold", "dim_acao")
duplicidade(T_ACAO, ["ticker"])
sem_fundamento = spark.table(T_ACAO).filter("lucro_controladores IS NULL")
registrar(T_ACAO, "ação sem lucro na DFP (companhia sem DFP no período)", "aviso", sem_fundamento.count(), exemplos(sem_fundamento, ["ticker", "empresa"]))

T_COTACAO = tabela("silver", "cotacao_diaria")
duplicidade(T_COTACAO, ["ticker", "data"])
for tabela_dim in (T_FII, T_ACAO):
    sem_cotacao = spark.table(tabela_dim).join(spark.table(T_COTACAO).select("ticker").distinct(), "ticker", "left_anti")
    registrar(tabela_dim, "ticker sem cotação no Yahoo Finance", "aviso", sem_cotacao.count(), exemplos(sem_cotacao, ["ticker"]))

janela_ticker = Window.partitionBy("ticker").orderBy("data")
saltos_preco = (
    spark.table(T_COTACAO)
    .withColumn("anterior", F.lag("fechamento").over(janela_ticker))
    .filter(F.abs(F.col("fechamento") / F.col("anterior") - 1) > 0.5)
)
registrar(T_COTACAO, "preço variou mais de 50% em um pregão", "aviso", saltos_preco.count(), exemplos(saltos_preco, ["ticker", "data", "anterior", "fechamento"]))

T_SERIE = tabela("gold", "serie_mensal")
sem_bench = spark.table(T_SERIE).filter("valor_benchmark IS NULL")
registrar(T_SERIE, "mês do ativo sem valor do benchmark", "aviso", sem_bench.count(), exemplos(sem_bench, ["tipo_ativo", "id_ativo", "benchmark", "mes"]))

# COMMAND ----------

# MAGIC %md
# MAGIC ## Tabelas não vazias

# COMMAND ----------

for schema, nome in (
    ("bronze", "coleta_manifesto"),
    ("config", "regras"),
    ("config", "parametros"),
    ("gold", "fato_benchmark"),
    ("gold", "dim_titulo_publico"),
    ("gold", "fato_titulo_preco"),
    ("gold", "dim_instituicao_financeira"),
    ("gold", "emissor_apelido"),
    ("gold", "dim_fundo"),
    ("gold", "fato_fundo_cota_mensal"),
    ("gold", "dim_fii"),
    ("gold", "dim_acao"),
    ("gold", "fato_cotacao"),
    ("gold", "fato_provento"),
    ("gold", "serie_mensal"),
    ("gold", "rentabilidade_janela"),
    ("gold", "dy_12m"),
):
    linhas = spark.table(tabela(schema, nome)).count()
    registrar(tabela(schema, nome), "tabela vazia", "falha", 1 if linhas == 0 else 0, f"{linhas} linhas")

for indice in ("CDI", "SELIC", "IPCA"):
    linhas = spark.table(tabela("gold", "fato_benchmark")).filter(F.col("indice") == indice).count()
    registrar(tabela("gold", "fato_benchmark"), f"benchmark {indice} vazio", "falha", 1 if linhas == 0 else 0, f"{linhas} linhas")

for indice in [r["benchmark"] for r in spark.table(tabela("config", "benchmarks")).filter("fonte_benchmark = 'cotacao'").collect()]:
    linhas = spark.table(tabela("gold", "fato_cotacao")).filter(F.col("ticker") == indice).count()
    registrar(tabela("gold", "fato_cotacao"), f"benchmark {indice} vazio", "falha", 1 if linhas == 0 else 0, f"{linhas} linhas")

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
