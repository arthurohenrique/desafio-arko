# Databricks notebook source
# MAGIC %md
# MAGIC # 10 · Config: regras, parâmetros e tabelas de referência curadas
# MAGIC
# MAGIC Carrega os arquivos de `etl/seeds` (enviados pelo coletor para `landing/seeds`) em tabelas do schema `config`.
# MAGIC Usa sempre a coleta mais recente, que corresponde à versão atual do repositório.
# MAGIC
# MAGIC | Tabela | Conteúdo |
# MAGIC | --- | --- |
# MAGIC | `config.regras` | Regras da filosofia, uma por linha, com condições em JSON Logic |
# MAGIC | `config.parametros` | Limites usados pelas regras e pelo ETL (valor em JSON) |
# MAGIC | `config.objetivos` | Objetivos na ordem de alocação |
# MAGIC | `config.emissores_apelidos` | Nomes populares de bancos ligados ao CNPJ base |
# MAGIC | `config.indices_referencia` | Índices de referência buscados no Yahoo (Ibovespa, proxy do IFIX) |
# MAGIC | `config.series_sgs` | Séries do SGS usadas como benchmark |
# MAGIC | `config.titulos_publicos_tipos` | Classificação dos tipos de título do Tesouro |

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

from pyspark.sql.types import (
    ArrayType,
    BooleanType,
    DateType,
    IntegerType,
    StringType,
    StructField,
    StructType,
)

COLETA_SEEDS = ultima_coleta("seeds")
PASTA_SEEDS = f"{LANDING}/seeds/{COLETA_SEEDS}"
print(f"Seeds da coleta {COLETA_SEEDS}")


def ler_seed(nome: str, esquema: StructType):
    return (
        spark.read.option("header", True)
        .option("encoding", "UTF-8")
        .option("quote", '"')
        .option("escape", '"')
        .option("mode", "FAILFAST")  # linha fora do esquema interrompe o Job
        .schema(esquema)
        .csv(f"{PASTA_SEEDS}/{nome}")
    )


def texto(*nomes: str, obrigatorios: bool = True) -> StructType:
    return StructType([StructField(n, StringType(), not obrigatorios) for n in nomes])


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
gravar(tipos_titulo, "config", "titulos_publicos_tipos",
       "Classificação de cada tipo de título do Tesouro Direto: indexador, cupom e categoria")

# COMMAND ----------

parametros_df = ler_seed("parametros.csv", texto("chave", "valor", "tipo", "secao", "descricao"))
# Todo valor precisa ser JSON válido: número, texto entre aspas ou lista.
for linha in parametros_df.collect():
    try:
        json.loads(linha["valor"])
    except json.JSONDecodeError as erro:
        raise ValueError(f"Parâmetro {linha['chave']} com valor inválido: {linha['valor']!r}") from erro
gravar(parametros_df, "config", "parametros",
       "Limites da filosofia usados pelas regras e pelo ETL. valor está em JSON; mudar um limite não exige mexer em código")

objetivos = ler_seed(
    "objetivos.csv",
    StructType(
        [
            StructField("codigo", StringType(), False),
            StructField("ordem", IntegerType(), False),
            StructField("nome", StringType(), False),
            StructField("descricao", StringType(), False),
        ]
    ),
)
gravar(objetivos, "config", "objetivos", "Objetivos de investimento na ordem de alocação da filosofia (4.1)")

apelidos = ler_seed("emissores_apelidos.csv", texto("apelido", "cnpj_base", "nome_oficial"))
gravar(apelidos, "config", "emissores_apelidos",
       "Nomes populares de instituições financeiras ligados ao CNPJ base do IF.data")

indices = ler_seed("indices_referencia.csv", texto("simbolo_yahoo", "ticker", "nome", "observacao", obrigatorios=False))
gravar(indices, "config", "indices_referencia", "Índices de referência buscados no Yahoo Finance")

benchmarks = ler_seed("benchmarks.csv", texto("classe", "indexador", "benchmark", "fonte_benchmark"))
gravar(benchmarks, "config", "benchmarks",
       "Benchmark do gráfico de rentabilidade por classe de ativo (e indexador, no Tesouro); * vale para qualquer indexador")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Regras
# MAGIC
# MAGIC As condições (`aplica_se` e `passa`) ficam como texto JSON, no formato JSON Logic. O motor de regras da aplicação
# MAGIC lê esta tabela e avalia as condições sobre as características do ativo.

# COMMAND ----------

CAMPOS_REGRA = [
    "id", "nome", "secao", "classes", "efeito", "objetivo", "prioridade", "aplica_se", "requer",
    "se_faltar_dado", "passa", "mensagem_ok", "mensagem_falha", "alternativa",
]
EFEITOS = {"veta", "condiciona", "informa", "objetivo"}

regras = ler_json_texto(f"{PASTA_SEEDS}/regras.json")
codigos_objetivo = {linha["codigo"] for linha in objetivos.collect()}
ids = set()
linhas_regras = []
for regra in regras:
    if regra["id"] in ids:
        raise ValueError(f"Regra duplicada: {regra['id']}")
    ids.add(regra["id"])
    if regra["efeito"] not in EFEITOS:
        raise ValueError(f"Regra {regra['id']}: efeito inválido {regra['efeito']!r}")
    if regra["efeito"] == "objetivo" and regra.get("objetivo") not in codigos_objetivo:
        raise ValueError(f"Regra {regra['id']}: objetivo {regra.get('objetivo')!r} não existe em objetivos.csv")
    linhas_regras.append(
        (
            regra["id"], regra["nome"], regra["secao"], regra["classes"], regra["efeito"], regra.get("objetivo"),
            int(regra["prioridade"]), json.dumps(regra["aplica_se"], ensure_ascii=False), regra["requer"],
            regra["se_faltar_dado"], json.dumps(regra["passa"], ensure_ascii=False), regra["mensagem_ok"],
            regra["mensagem_falha"], regra["alternativa"],
        )
    )

ESQUEMA_REGRAS = StructType(
    [
        StructField("id", StringType(), False),
        StructField("nome", StringType(), False),
        StructField("secao", StringType(), False),
        StructField("classes", ArrayType(StringType()), False),
        StructField("efeito", StringType(), False),
        StructField("objetivo", StringType(), True),
        StructField("prioridade", IntegerType(), False),
        StructField("aplica_se", StringType(), False),
        StructField("requer", ArrayType(StringType()), False),
        StructField("se_faltar_dado", StringType(), False),
        StructField("passa", StringType(), False),
        StructField("mensagem_ok", StringType(), True),
        StructField("mensagem_falha", StringType(), True),
        StructField("alternativa", StringType(), True),
    ]
)
gravar(
    spark.createDataFrame(linhas_regras, schema=ESQUEMA_REGRAS),
    "config",
    "regras",
    "Regras da filosofia de investimento. aplica_se e passa estão em JSON Logic; efeito: veta, condiciona, informa ou objetivo",
)
