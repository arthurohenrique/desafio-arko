# Databricks notebook source
# MAGIC %md
# MAGIC # 00 · Teste de acesso às fontes públicas
# MAGIC
# MAGIC **Fase 0.** Verifica se o compute do Databricks (Free Edition, serverless) consegue baixar cada fonte pública
# MAGIC que o ETL vai usar. O teste só lê os primeiros bytes de cada fonte e não grava nada.
# MAGIC
# MAGIC **Como usar:** importe este arquivo no workspace (Workspace > Import, ou pela integração Git) e rode todas as células.
# MAGIC
# MAGIC **Se alguma fonte falhar:** o ETL usa o plano B descrito no README — baixar o arquivo fora do Databricks e
# MAGIC enviá-lo para um Volume do Unity Catalog. A ingestão passa a ler do Volume em vez da URL.

# COMMAND ----------

import time

import requests

# Cabeçalho genérico: alguns servidores recusam requisições sem User-Agent.
HEADERS = {"User-Agent": "Mozilla/5.0 (compatible; desafio-arko-etl/0.1)"}

# Quantos bytes ler de cada fonte. Basta para provar que o download funciona.
BYTES_AMOSTRA = 64 * 1024

TIMEOUT_SEGUNDOS = 30

FONTES = [
    (
        "SGS/BCB: CDI (série 12)",
        "https://api.bcb.gov.br/dados/serie/bcdata.sgs.12/dados/ultimos/5?formato=json",
    ),
    (
        "IF.data/BCB: cadastro de instituições (segmentação S1-S5)",
        "https://olinda.bcb.gov.br/olinda/servico/IFDATA/versao/v1/odata/",
    ),
    (
        "CVM: cadastro de fundos",
        "https://dados.cvm.gov.br/dados/FI/CAD/DADOS/",
    ),
    (
        "CVM: informe diário de fundos",
        "https://dados.cvm.gov.br/dados/FI/DOC/INF_DIARIO/DADOS/",
    ),
    (
        "Tesouro Transparente: preços e taxas do Tesouro Direto",
        "https://www.tesourotransparente.gov.br/ckan/dataset/df56aa42-484a-4a59-8184-7676580c81e3"
        "/resource/796d2059-14e9-44e3-80c9-2d9e30b405c1/download/PrecoTaxaTesouroDireto.csv",
    ),
    (
        "Yahoo Finance: cotações e proventos (ações e FIIs)",
        "https://query1.finance.yahoo.com/v8/finance/chart/PETR4.SA?range=5d&interval=1d",
    ),
    (
        "brapi: cotações (alternativa ao Yahoo)",
        "https://brapi.dev/api/quote/PETR4",
    ),
]

# COMMAND ----------


def testar_fonte(nome: str, url: str) -> dict:
    """Baixa uma amostra da URL e devolve o resultado do teste. Nunca levanta exceção."""
    inicio = time.monotonic()
    try:
        with requests.get(url, headers=HEADERS, stream=True, timeout=TIMEOUT_SEGUNDOS) as resposta:
            amostra = b""
            for bloco in resposta.iter_content(chunk_size=8192):
                amostra += bloco
                if len(amostra) >= BYTES_AMOSTRA:
                    break
            return {
                "fonte": nome,
                "url": url,
                "acessivel": resposta.ok and len(amostra) > 0,
                "http_status": resposta.status_code,
                "bytes_lidos": len(amostra),
                "segundos": round(time.monotonic() - inicio, 2),
                "erro": None if resposta.ok else resposta.reason,
            }
    except requests.RequestException as erro:
        return {
            "fonte": nome,
            "url": url,
            "acessivel": False,
            "http_status": None,
            "bytes_lidos": 0,
            "segundos": round(time.monotonic() - inicio, 2),
            "erro": f"{type(erro).__name__}: {erro}"[:500],
        }


resultados = [testar_fonte(nome, url) for nome, url in FONTES]

# COMMAND ----------

from pyspark.sql.types import (
    BooleanType,
    DoubleType,
    IntegerType,
    LongType,
    StringType,
    StructField,
    StructType,
)

ESQUEMA = StructType(
    [
        StructField("fonte", StringType()),
        StructField("url", StringType()),
        StructField("acessivel", BooleanType()),
        StructField("http_status", IntegerType()),
        StructField("bytes_lidos", LongType()),
        StructField("segundos", DoubleType()),
        StructField("erro", StringType()),
    ]
)

# Converte cada resultado em tupla na ordem do esquema, para não depender da ordem das chaves.
linhas = [tuple(r[campo.name] for campo in ESQUEMA.fields) for r in resultados]

display(spark.createDataFrame(linhas, schema=ESQUEMA))

# COMMAND ----------

falhas = [r["fonte"] for r in resultados if not r["acessivel"]]

if falhas:
    print("Fontes sem acesso a partir do Databricks (usar plano B: upload para Volume):")
    for nome in falhas:
        print(f"  - {nome}")
else:
    print("Todas as fontes estão acessíveis a partir do Databricks. O ETL pode baixar direto das URLs.")

# COMMAND ----------

# Devolve o resultado como saída do notebook. Assim, quando o notebook roda como Job,
# `databricks jobs get-run-output` mostra o resultado sem precisar abrir a interface.
import json

dbutils.notebook.exit(json.dumps(resultados, ensure_ascii=False))
