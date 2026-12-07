# Databricks notebook source
# MAGIC %md
# MAGIC # Funções comuns do ETL
# MAGIC
# MAGIC Incluído pelos outros notebooks com `%run ./_comum`. Lê os parâmetros do Job e define caminhos e funções
# MAGIC usadas em mais de uma camada.

# COMMAND ----------

import json
import os
import re
import zipfile
from functools import reduce

from pyspark.sql import DataFrame, Window
from pyspark.sql import functions as F

dbutils.widgets.text("catalogo", "arko")
dbutils.widgets.text("execucao_id", "manual")

CATALOGO = dbutils.widgets.get("catalogo")
EXECUCAO_ID = dbutils.widgets.get("execucao_id")

# O nome do catálogo entra em comandos SQL; só aceita identificadores simples.
if not re.fullmatch(r"[a-z_][a-z0-9_]*", CATALOGO):
    raise ValueError(f"Nome de catálogo inválido: {CATALOGO!r}")

LANDING = f"/Volumes/{CATALOGO}/bronze/landing"
EXTRAIDO = f"/Volumes/{CATALOGO}/bronze/extraido"
ENCODING_CVM = "ISO-8859-1"  # os CSVs da CVM são latin-1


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


def arquivos_vigentes(fonte: str, padrao: str = r".*") -> list[tuple[str, str]]:
    """Versão mais recente de cada arquivo da fonte, entre todas as coletas: lista de (coleta_id, caminho).

    Usada nas fontes grandes ou incrementais (CVM, cotações): cada arquivo é lido uma vez só, na
    coleta mais recente em que apareceu. O manifesto não entra.
    """
    vigentes: dict[str, tuple[str, str]] = {}
    for coleta_id in coletas(fonte):
        for item in dbutils.fs.ls(f"{LANDING}/{fonte}/{coleta_id}/"):
            if item.name != "manifesto.json" and re.fullmatch(padrao, item.name):
                vigentes[item.name] = (coleta_id, item.path.replace("dbfs:", ""))
    if not vigentes:
        raise RuntimeError(f"Nenhum arquivo '{padrao}' encontrado na fonte '{fonte}'. Rode a coleta antes.")
    return sorted(vigentes.values(), key=lambda x: x[1])


def extrair_zips(fonte: str, padrao_membro: str = r".*\.csv", padrao_zip: str = r".*\.zip") -> list[tuple[str, str]]:
    """Extrai, dos zips vigentes da fonte, os membros que casam com o padrão. Devolve (coleta_id, caminho).

    Os CSVs vão para o Volume `extraido`, na mesma organização da landing. Um membro já extraído
    da mesma coleta não é extraído de novo.
    """
    extraidos = []
    for coleta_id, caminho_zip in arquivos_vigentes(fonte, padrao_zip):
        destino = f"{EXTRAIDO}/{fonte}/{coleta_id}/{os.path.basename(caminho_zip)[:-4]}"
        with zipfile.ZipFile(caminho_zip) as z:
            for membro in z.namelist():
                if not re.fullmatch(padrao_membro, os.path.basename(membro)):
                    continue
                alvo = f"{destino}/{os.path.basename(membro)}"
                if not os.path.exists(alvo):
                    os.makedirs(destino, exist_ok=True)
                    with z.open(membro) as origem, open(alvo, "wb") as saida:
                        while bloco := origem.read(16 * 1024 * 1024):
                            saida.write(bloco)
                extraidos.append((coleta_id, alvo))
    return extraidos


def ler_csvs(arquivos: list[tuple[str, str]], sep: str = ";", encoding: str = ENCODING_CVM) -> DataFrame:
    """Lê cada CSV com o próprio cabeçalho (todas as colunas como texto) e une pelo nome das colunas.

    Ler arquivo por arquivo evita que o Spark aplique o cabeçalho do primeiro a todos, o que trocaria
    colunas quando o layout muda entre anos (como no informe diário antes e depois da CVM 175).
    """
    if not arquivos:
        raise RuntimeError("Nenhum arquivo para ler.")
    partes = []
    for coleta_id, caminho in arquivos:
        df = (
            spark.read.option("header", True)
            .option("sep", sep)
            .option("encoding", encoding)
            .option("inferSchema", False)
            .csv(caminho)
            .withColumn("_coleta_id", F.lit(coleta_id))
            .withColumn("_arquivo_origem", F.lit(caminho))
        )
        partes.append(df)
    return reduce(lambda a, b: a.unionByName(b, allowMissingColumns=True), partes)


def ler_json_texto(caminho: str):
    """Lê um arquivo JSON pequeno do Volume."""
    with open(caminho, encoding="utf-8") as arquivo:
        return json.load(arquivo)


def so_digitos(coluna):
    """CNPJ ou código sem pontuação."""
    return F.regexp_replace(coluna, r"[^0-9]", "")


def numero(coluna, precisao: int = 24, escala: int = 6):
    """Texto com ponto decimal (padrão CVM) em decimal; texto inválido vira nulo."""
    return F.expr(f"try_cast(nullif(trim({coluna}), '') AS DECIMAL({precisao},{escala}))")


def data_iso(coluna):
    """Texto 'yyyy-MM-dd' em data; texto inválido vira nulo."""
    return F.expr(f"try_to_date(nullif(trim({coluna}), ''), 'yyyy-MM-dd')")


def normalizar_nome(coluna):
    """Minúsculas, sem acento e sem pontuação, para busca por nome."""
    sem_acento = F.translate(
        F.lower(coluna),
        "áàâãäéèêëíìîïóòôõöúùûüçñ",
        "aaaaaeeeeiiiiooooouuuucn",
    )
    return F.trim(F.regexp_replace(F.regexp_replace(sem_acento, r"[^a-z0-9]+", " "), r"\s+", " "))


def primeiro_por(df: DataFrame, chaves: list[str], ordem: list) -> DataFrame:
    """Mantém uma linha por chave: a primeira segundo `ordem` (lista de colunas já com .desc()/.asc())."""
    janela = Window.partitionBy(*chaves).orderBy(*ordem)
    return df.withColumn("_ordem", F.row_number().over(janela)).filter("_ordem = 1").drop("_ordem")


def parametros() -> dict:
    """Parâmetros da filosofia (config.parametros) já convertidos: números e JSON."""
    valores = {}
    for linha in spark.table(tabela("config", "parametros")).collect():
        valores[linha["chave"]] = json.loads(linha["valor"])
    return valores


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
