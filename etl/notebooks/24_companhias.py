# Databricks notebook source
# MAGIC %md
# MAGIC # 24 · Companhias abertas e ações (CVM)
# MAGIC
# MAGIC | Camada | Tabela | Conteúdo |
# MAGIC | --- | --- | --- |
# MAGIC | bronze | `cvm_cia_cadastro` | Cadastro de companhias abertas, como texto |
# MAGIC | bronze | `cvm_cia_valor_mobiliario` | Valores mobiliários do FCA (códigos de negociação, segmento), como texto |
# MAGIC | bronze | `cvm_cia_dfp_dre` / `_bpp` / `_composicao_capital` | DFP: resultado, passivo e capital, como texto |
# MAGIC | silver | `companhia` | Companhia: setor de atividade e situação |
# MAGIC | silver | `acao_listada` | Ticker de ação ou unit em bolsa: companhia, espécie (ON, PN, UNIT), segmento de listagem |
# MAGIC | silver | `dfp_indicador` | Companhia × exercício: lucro, lucro dos controladores, receita, patrimônio líquido |
# MAGIC | silver | `capital_social` | Companhia × exercício: ações ON e PN em circulação (sem tesouraria) |
# MAGIC | gold | `dim_acao` | Um ticker por linha, com fundamentos para os três filtros da regra 4.6 |
# MAGIC
# MAGIC **Contas da DFP:** o código muda entre empresas comuns e bancos (o lucro é 3.11 numa e 3.09 noutra; o PL é 2.03 numa e
# MAGIC 2.07 noutra). Por isso as contas são achadas pela descrição padronizada da CVM, no segundo nível do plano de contas:
# MAGIC "Lucro ... Consolidado do Período" (ou "do Período" no individual), o filho "Atribuído ... Controladora",
# MAGIC "Patrimônio Líquido ..." e o filho "... Não Controladores". O consolidado tem preferência sobre o individual.

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

# MAGIC %md
# MAGIC ## Bronze

# COMMAND ----------

gravar(ler_csvs(arquivos_vigentes("cvm_cia_cadastro", r"cad_cia_aberta\.csv")), "bronze", "cvm_cia_cadastro",
       "Cadastro de companhias abertas, como veio da CVM")

fca = extrair_zips("cvm_cia_fca", r"fca_cia_aberta_valor_mobiliario_\d{4}\.csv")
gravar(ler_csvs(fca), "bronze", "cvm_cia_valor_mobiliario", "Valores mobiliários do FCA, como veio da CVM")

dfp = extrair_zips("cvm_cia_dfp", r"dfp_cia_aberta_(DRE_con|DRE_ind|BPP_con|BPP_ind|composicao_capital)_\d{4}\.csv")
gravar(ler_csvs([a for a in dfp if "_DRE_" in a[1]]), "bronze", "cvm_cia_dfp_dre", "DFP: demonstração do resultado, como veio da CVM")
gravar(ler_csvs([a for a in dfp if "_BPP_" in a[1]]), "bronze", "cvm_cia_dfp_bpp", "DFP: balanço patrimonial passivo, como veio da CVM")
gravar(ler_csvs([a for a in dfp if "_composicao_capital_" in a[1]]), "bronze", "cvm_cia_dfp_composicao_capital",
       "DFP: composição do capital social, como veio da CVM")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Silver

# COMMAND ----------

cadastro = primeiro_por(spark.table(tabela("bronze", "cvm_cia_cadastro")), ["CNPJ_CIA"], [F.col("_coleta_id").desc()])
companhia = cadastro.select(
    F.lpad(so_digitos("CNPJ_CIA"), 14, "0").alias("cnpj"),
    F.trim("DENOM_SOCIAL").alias("razao_social"),
    F.expr("nullif(trim(DENOM_COMERC), '')").alias("nome_comercial"),
    F.expr("nullif(trim(SETOR_ATIV), '')").alias("setor"),
    F.trim("SIT").alias("situacao"),
    F.expr("nullif(trim(CONTROLE_ACIONARIO), '')").alias("controle_acionario"),
    F.trim("CD_CVM").alias("codigo_cvm"),
)
gravar(companhia, "silver", "companhia", "Companhias abertas: setor de atividade e situação no cadastro da CVM")

# COMMAND ----------

vm = spark.table(tabela("bronze", "cvm_cia_valor_mobiliario"))
vm = vm.filter(
    (F.col("Mercado") == "Bolsa")
    & F.col("Valor_Mobiliario").rlike("^(Ações|Units)")
    & (F.coalesce(F.trim("Data_Fim_Negociacao"), F.lit("")) == "")
    & F.upper(F.trim("Codigo_Negociacao")).rlike(r"^[A-Z][A-Z0-9]{3}[0-9]{1,2}$")
)
acao_listada = primeiro_por(
    vm.withColumn("ticker", F.upper(F.trim("Codigo_Negociacao"))),
    ["ticker"],
    [F.col("Data_Referencia").desc(), F.expr("try_cast(Versao AS INT)").desc_nulls_last(), F.col("_coleta_id").desc()],
).select(
    "ticker",
    F.lpad(so_digitos("CNPJ_Companhia"), 14, "0").alias("cnpj"),
    F.trim("Nome_Empresarial").alias("razao_social"),
    F.when(F.col("Valor_Mobiliario").startswith("Units"), "UNIT")
    .when(F.col("Valor_Mobiliario").contains("Ordin"), "ON")
    .when(F.col("Valor_Mobiliario").contains("Prefer"), "PN")
    .otherwise(F.col("Valor_Mobiliario"))
    .alias("especie"),
    F.expr("nullif(trim(Segmento), '')").alias("segmento_listagem"),
    data_iso("Data_Inicio_Negociacao").alias("data_inicio_negociacao"),
    data_iso("Data_Referencia").alias("data_referencia_fca"),
)
gravar(acao_listada, "silver", "acao_listada",
       "Ações e units negociadas em bolsa (FCA mais recente): companhia, espécie e segmento de listagem")

# COMMAND ----------


def contas(nome_bronze: str, demonstracao: str):
    """Contas da DFP no último exercício e no anterior, versão mais recente, valores em R$."""
    df = spark.table(tabela("bronze", nome_bronze))
    df = df.select(
        F.lpad(so_digitos("CNPJ_CIA"), 14, "0").alias("cnpj"),
        data_iso("DT_REFER").alias("data_referencia"),
        F.expr("try_cast(VERSAO AS INT)").alias("versao"),
        F.when(F.col("GRUPO_DFP").contains("Consolidado"), "con").otherwise("ind").alias("grupo"),
        F.lit(demonstracao).alias("demonstracao"),
        F.when(F.upper("ORDEM_EXERC").startswith("PEN"), "PENULTIMO").otherwise("ULTIMO").alias("exercicio"),
        data_iso("DT_FIM_EXERC").alias("data_fim_exercicio"),
        F.trim("CD_CONTA").alias("cd_conta"),
        F.trim("DS_CONTA").alias("ds_conta"),
        (numero("VL_CONTA", 30, 4) * F.when(F.upper("ESCALA_MOEDA") == "MIL", 1000).otherwise(1)).alias("valor"),
        numero("VL_CONTA", 30, 8).alias("valor_sem_escala"),
    )
    maior_versao = df.groupBy("cnpj", "data_referencia", "grupo").agg(F.max("versao").alias("_max"))
    return df.join(maior_versao, ["cnpj", "data_referencia", "grupo"]).filter(F.col("versao") == F.col("_max")).drop("_max")


dre = contas("cvm_cia_dfp_dre", "DRE")
bpp = contas("cvm_cia_dfp_bpp", "BPP")
nivel = F.size(F.split("cd_conta", r"\."))

# Lucro líquido do período (segundo nível da DRE) e a parte dos controladores (filho da conta de lucro).
lucro = dre.filter((nivel == 2) & F.lower("ds_conta").rlike(r"^lucro.*per.odo")).select(
    "cnpj", "data_referencia", "grupo", "exercicio", "data_fim_exercicio",
    F.col("cd_conta").alias("cd_lucro"), F.col("valor").alias("lucro_liquido"),
)
lucro = primeiro_por(lucro, ["cnpj", "data_referencia", "grupo", "exercicio"], [F.col("cd_lucro").desc()])
pai = F.regexp_extract("cd_conta", r"^(\d+\.\d+)\.", 1)
controladora = dre.filter((nivel == 3) & F.lower("ds_conta").rlike("controladora")).select(
    "cnpj", "data_referencia", "grupo", "exercicio", pai.alias("cd_lucro"), F.col("valor").alias("lucro_controladores"),
)
receita = dre.filter(F.col("cd_conta") == "3.01").select(
    "cnpj", "data_referencia", "grupo", "exercicio", F.col("valor").alias("receita")
)

# Lucro por ação básico (R$/ação). A DFP traz por espécie em 3.99.01.xx ("ON", "PN", "PNA"...) ou só no total
# (3.99.01 ou 3.99). O LPA já vem em R$ por ação, sem a escala "MIL" das outras contas: usa o valor sem escala.
lpa_especie = (
    dre.filter(F.col("cd_conta").startswith("3.99.01.") & (F.col("valor") != 0))
    .withColumn("especie_lpa", F.when(F.upper("ds_conta").startswith("ON"), "ON").when(F.upper("ds_conta").startswith("PN"), "PN"))
    .groupBy("cnpj", "data_referencia", "grupo", "exercicio")
    .agg(
        F.max(F.when(F.col("especie_lpa") == "ON", F.col("valor_sem_escala"))).alias("lpa_on"),
        F.max(F.when(F.col("especie_lpa") == "PN", F.col("valor_sem_escala"))).alias("lpa_pn"),
    )
)
lpa_total = (
    dre.filter(F.col("cd_conta").isin("3.99", "3.99.01") & (F.col("valor") != 0))
    .groupBy("cnpj", "data_referencia", "grupo", "exercicio")
    .agg(F.max("valor_sem_escala").alias("lpa_geral"))
)

pl = bpp.filter((nivel == 2) & F.lower("ds_conta").rlike(r"^patrim.nio l.quido")).select(
    "cnpj", "data_referencia", "grupo", "exercicio", F.col("cd_conta").alias("cd_pl"), F.col("valor").alias("patrimonio_liquido_total"),
)
nao_controladores = bpp.filter((nivel == 3) & F.lower("ds_conta").rlike(r"n.o controladores")).select(
    "cnpj", "data_referencia", "grupo", "exercicio", pai.alias("cd_pl"), F.col("valor").alias("pl_nao_controladores"),
)

chave = ["cnpj", "data_referencia", "grupo", "exercicio"]
# Os filhos só entram se forem filhos da conta escolhida (junção pelo código do pai).
indicadores = (
    lucro.join(controladora, chave + ["cd_lucro"], "left")
    .join(receita, chave, "left")
    .join(pl, chave, "left")
    .join(nao_controladores, chave + ["cd_pl"], "left")
    .join(lpa_especie, chave, "left")
    .join(lpa_total, chave, "left")
    .select(
        *chave,
        "data_fim_exercicio",
        "lucro_liquido",
        F.coalesce("lucro_controladores", "lucro_liquido").alias("lucro_controladores"),
        "receita",
        (F.col("patrimonio_liquido_total") - F.coalesce("pl_nao_controladores", F.lit(0))).alias("patrimonio_liquido_controladores"),
        "lpa_on",
        "lpa_pn",
        "lpa_geral",
    )
)
# Uma linha por companhia, exercício e grupo; o consolidado tem preferência sobre o individual.
indicadores = primeiro_por(
    indicadores, ["cnpj", "data_referencia", "exercicio"], [F.col("grupo").asc()]  # "con" < "ind"
)
gravar(indicadores, "silver", "dfp_indicador",
       "Indicadores anuais por companhia (R$): lucro líquido, lucro dos controladores, receita, PL dos controladores, "
       "lucro por ação básico (R$/ação) por espécie")

capital = spark.table(tabela("bronze", "cvm_cia_dfp_composicao_capital")).select(
    F.lpad(so_digitos("CNPJ_CIA"), 14, "0").alias("cnpj"),
    data_iso("DT_REFER").alias("data_referencia"),
    F.expr("try_cast(VERSAO AS INT)").alias("versao"),
    (F.coalesce(numero("QT_ACAO_ORDIN_CAP_INTEGR", 24, 0), F.lit(0)) - F.coalesce(numero("QT_ACAO_ORDIN_TESOURO", 24, 0), F.lit(0))).alias("acoes_on"),
    (F.coalesce(numero("QT_ACAO_PREF_CAP_INTEGR", 24, 0), F.lit(0)) - F.coalesce(numero("QT_ACAO_PREF_TESOURO", 24, 0), F.lit(0))).alias("acoes_pn"),
)
capital = primeiro_por(capital, ["cnpj", "data_referencia"], [F.col("versao").desc_nulls_last()]).drop("versao")
gravar(capital, "silver", "capital_social", "Ações ON e PN em circulação (capital integralizado menos tesouraria) por exercício")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Gold
# MAGIC
# MAGIC - Fundamentos do exercício mais recente de cada companhia; `lucro_positivo` exige lucro dos controladores positivo no
# MAGIC   último e no penúltimo exercício.
# MAGIC - `roe` = lucro dos controladores / PL dos controladores.
# MAGIC - **Escala das ações:** algumas companhias informam a composição do capital em milhares de ações, sem indicar a
# MAGIC   escala no arquivo (Vale, Itaú, Taesa). O número de ações implícito no lucro (`lucro / LPA`) é comparado com o
# MAGIC   informado: se for perto de 1.000 vezes maior, as quantidades são multiplicadas por 1.000.
# MAGIC - `valor_mercado` = ações ON × último preço da ON + ações PN × último preço da PN. Se só uma espécie tem cotação,
# MAGIC   o preço dela vale para as duas.
# MAGIC - `p_l` = preço / LPA da espécie do ticker; sem LPA da espécie (ou para units), valor de mercado / lucro dos controladores.

# COMMAND ----------

ultimo_ref = spark.table(tabela("silver", "dfp_indicador")).groupBy("cnpj").agg(F.max("data_referencia").alias("data_referencia"))
ind = spark.table(tabela("silver", "dfp_indicador")).join(ultimo_ref, ["cnpj", "data_referencia"])
ultimo = ind.filter(F.col("exercicio") == "ULTIMO").select(
    "cnpj", "data_referencia", "data_fim_exercicio", "lucro_controladores", "receita", "patrimonio_liquido_controladores",
    "lpa_on", "lpa_pn", "lpa_geral",
)
penultimo = ind.filter(F.col("exercicio") == "PENULTIMO").select(
    "cnpj", F.col("lucro_controladores").alias("lucro_controladores_anterior")
)
fundamentos = ultimo.join(penultimo, "cnpj", "left").join(
    spark.table(tabela("silver", "capital_social")), ["cnpj", "data_referencia"], "left"
)

precos = primeiro_por(spark.table(tabela("silver", "cotacao_diaria")), ["ticker"], [F.col("data").desc()]).select(
    "ticker", F.col("fechamento").alias("preco"), F.col("data").alias("data_preco")
)
listadas = spark.table(tabela("silver", "acao_listada")).join(precos, "ticker", "left")
preco_especie = listadas.groupBy("cnpj").agg(
    # A espécie com maior volume de negociação tende a ser a do ticker principal; aqui basta um preço por espécie.
    F.max(F.when(F.col("especie") == "ON", F.col("preco"))).alias("preco_on"),
    F.max(F.when(F.col("especie") == "PN", F.col("preco"))).alias("preco_pn"),
)

lpa_ref = F.coalesce("lpa_on", "lpa_pn", "lpa_geral")
acoes_informadas = F.col("acoes_on") + F.col("acoes_pn")
acoes_implicitas = F.col("lucro_controladores") / F.when(lpa_ref > 0, lpa_ref)
razao = (acoes_implicitas / F.when(acoes_informadas > 0, acoes_informadas)).cast("double")
fator_escala = F.when(razao.between(300, 3000), F.lit(1000)).otherwise(F.lit(1))

valor_mercado = fator_escala * (
    F.col("acoes_on") * F.coalesce("preco_on", "preco_pn") + F.col("acoes_pn") * F.coalesce("preco_pn", "preco_on")
)
lpa_ticker = F.when(F.col("especie") == "ON", F.coalesce("lpa_on", "lpa_geral")).when(
    F.col("especie") == "PN", F.coalesce("lpa_pn", "lpa_geral")
)
p_l = F.coalesce(
    F.col("preco") / F.when(lpa_ticker > 0, lpa_ticker),
    F.col("valor_mercado") / F.when(F.col("lucro_controladores") > 0, F.col("lucro_controladores")),
)

dim_acao = (
    listadas.join(spark.table(tabela("silver", "companhia")).select("cnpj", "nome_comercial", "setor", "situacao"), "cnpj", "left")
    .join(fundamentos, "cnpj", "left")
    .join(preco_especie, "cnpj", "left")
    .withColumn("valor_mercado", valor_mercado)
    .withColumn("lpa", lpa_ticker)
    .select(
        "ticker",
        "cnpj",
        F.coalesce("nome_comercial", "razao_social").alias("empresa"),
        "razao_social",
        normalizar_nome(F.coalesce("nome_comercial", "razao_social")).alias("nome_normalizado"),
        "especie",
        "setor",
        "segmento_listagem",
        "situacao",
        "preco",
        "data_preco",
        F.col("data_fim_exercicio").alias("data_balanco"),
        "receita",
        "lucro_controladores",
        "lucro_controladores_anterior",
        ((F.col("lucro_controladores") > 0) & (F.col("lucro_controladores_anterior") > 0)).alias("lucro_positivo"),
        "patrimonio_liquido_controladores",
        F.round(
            (F.col("lucro_controladores") / F.when(F.col("patrimonio_liquido_controladores") > 0, F.col("patrimonio_liquido_controladores"))).cast("double"),
            4,
        ).alias("roe"),
        F.round(F.col("valor_mercado").cast("double"), 0).alias("valor_mercado"),
        F.round(F.col("lpa").cast("double"), 4).alias("lpa"),
        F.round(p_l.cast("double"), 2).alias("p_l"),
    )
)
gravar(dim_acao, "gold", "dim_acao",
       "Ações e units em bolsa com setor, segmento de listagem e fundamentos (ROE, P/L, valor de mercado) para a regra 4.6")
