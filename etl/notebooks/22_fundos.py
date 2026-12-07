# Databricks notebook source
# MAGIC %md
# MAGIC # 22 · Fundos de investimento (CVM)
# MAGIC
# MAGIC | Camada | Tabela | Conteúdo |
# MAGIC | --- | --- | --- |
# MAGIC | bronze | `cvm_fi_registro_classe` | Cadastro das classes de cotas (Resolução CVM 175), como texto |
# MAGIC | bronze | `cvm_fi_registro_fundo` | Cadastro dos fundos (administrador, gestor, constituição), como texto |
# MAGIC | bronze | `cvm_fi_extrato` | Extrato de informações (prazos de resgate, fundo de cotas, taxas), como texto |
# MAGIC | bronze | `cvm_fi_inf_diario` | Informe diário dos últimos 37 meses, como texto |
# MAGIC | silver | `fundo_classe` | Uma linha por classe de cotas, com dados do fundo |
# MAGIC | silver | `fundo_extrato` | Extrato mais recente de cada classe |
# MAGIC | silver | `fundo_cota_diaria` | Classe × data: cota, patrimônio, cotistas (só o nível da classe, sem subclasses) |
# MAGIC | gold | `dim_fundo` | Classes em funcionamento, com prazo de resgate, histórico e segmento do administrador |
# MAGIC | gold | `fato_fundo_cota_mensal` | Última cota de cada mês, para rentabilidade e gráfico |
# MAGIC
# MAGIC FIIs têm tratamento próprio no notebook 23.

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

# MAGIC %md
# MAGIC ## Bronze

# COMMAND ----------

cadastro = extrair_zips("cvm_fi_cadastro", r"registro_(classe|fundo)\.csv")
gravar(ler_csvs([a for a in cadastro if a[1].endswith("registro_classe.csv")]), "bronze", "cvm_fi_registro_classe",
       "Cadastro de classes de cotas de fundos (CVM 175), como veio da CVM")
gravar(ler_csvs([a for a in cadastro if a[1].endswith("registro_fundo.csv")]), "bronze", "cvm_fi_registro_fundo",
       "Cadastro de fundos (CVM 175), como veio da CVM")

gravar(ler_csvs(arquivos_vigentes("cvm_fi_extrato", r"extrato_fi_\d{4}\.csv")), "bronze", "cvm_fi_extrato",
       "Extrato de informações dos fundos, como veio da CVM")

gravar(ler_csvs(extrair_zips("cvm_fi_inf_diario", r"inf_diario_fi_\d{6}\.csv")), "bronze", "cvm_fi_inf_diario",
       "Informe diário dos fundos (cota, PL, cotistas), como veio da CVM; os layouts antes e depois da CVM 175 ficam unidos pelo nome da coluna")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Silver

# COMMAND ----------

classe = primeiro_por(
    spark.table(tabela("bronze", "cvm_fi_registro_classe")), ["ID_Registro_Classe"], [F.col("_coleta_id").desc()]
)
fundo = primeiro_por(
    spark.table(tabela("bronze", "cvm_fi_registro_fundo")), ["ID_Registro_Fundo"], [F.col("_coleta_id").desc()]
).select(
    "ID_Registro_Fundo",
    F.lpad(so_digitos("CNPJ_Fundo"), 14, "0").alias("cnpj_fundo"),
    data_iso("Data_Constituicao").alias("fundo_data_constituicao"),
    data_iso("Data_Registro").alias("fundo_data_registro"),
    F.lpad(so_digitos("CNPJ_Administrador"), 14, "0").alias("administrador_cnpj"),
    F.trim("Administrador").alias("administrador_nome"),
    F.lpad(so_digitos("CPF_CNPJ_Gestor"), 14, "0").alias("gestor_cnpj"),
    F.trim("Gestor").alias("gestor_nome"),
)

fundo_classe = classe.join(fundo, "ID_Registro_Fundo", "left").select(
    F.lpad(so_digitos("CNPJ_Classe"), 14, "0").alias("cnpj"),
    F.trim("Denominacao_Social").alias("nome"),
    # "Classes de Cotas de Fundos FIF (FAPI)" → FIF
    F.regexp_extract("Tipo_Classe", r"Fundos\s+([A-Za-z]+)", 1).alias("tipo_fundo"),
    F.col("Tipo_Classe").alias("tipo_classe_cvm"),
    F.expr("nullif(trim(Classificacao), '')").alias("classificacao"),
    F.expr("nullif(trim(Classificacao_Anbima), '')").alias("classificacao_anbima"),
    F.expr("nullif(trim(Indicador_Desempenho), '')").alias("indicador_desempenho"),
    (F.col("Classe_Cotas") == "S").alias("classe_de_cotas"),
    # A classe pode ter sido registrada na adaptação à CVM 175; o histórico conta desde o início mais antigo.
    F.least(
        data_iso("Data_Inicio"), data_iso("Data_Constituicao"), F.col("fundo_data_constituicao"), F.col("fundo_data_registro")
    ).alias("data_inicio"),
    F.trim("Situacao").alias("situacao"),
    (F.col("Exclusivo") == "S").alias("exclusivo"),
    F.expr("nullif(trim(Publico_Alvo), '')").alias("publico_alvo"),
    F.expr("nullif(trim(Tributacao_Longo_Prazo), '')").alias("tributacao_longo_prazo"),
    F.expr("nullif(trim(Forma_Condominio), '')").alias("forma_condominio"),
    numero("Patrimonio_Liquido", 24, 2).alias("patrimonio_liquido_cadastro"),
    data_iso("Data_Patrimonio_Liquido").alias("data_patrimonio_liquido_cadastro"),
    "cnpj_fundo",
    "administrador_cnpj",
    "administrador_nome",
    "gestor_cnpj",
    "gestor_nome",
)
# Se o mesmo CNPJ aparece em mais de uma classe, fica a que está em funcionamento.
em_funcionamento = (F.col("situacao") == "Em Funcionamento Normal").cast("int")
fundo_classe = primeiro_por(fundo_classe, ["cnpj"], [em_funcionamento.desc(), F.col("data_inicio").asc_nulls_last()])
gravar(fundo_classe, "silver", "fundo_classe", "Classes de cotas de fundos com dados do fundo, administrador e gestor")

# COMMAND ----------

extrato = spark.table(tabela("bronze", "cvm_fi_extrato"))
cnpj_extrato = F.coalesce(
    *[F.col(c) for c in ("CNPJ_FUNDO_CLASSE", "CNPJ_FUNDO") if c in extrato.columns]
)
extrato = extrato.select(
    F.lpad(so_digitos(cnpj_extrato), 14, "0").alias("cnpj"),
    data_iso("DT_COMPTC").alias("data_competencia"),
    (F.col("FUNDO_COTAS") == "S").alias("fundo_de_cotas"),
    F.expr("try_cast(nullif(trim(QT_DIA_RESGATE_COTAS), '') AS INT)").alias("dias_conversao_resgate"),
    F.expr("try_cast(nullif(trim(QT_DIA_PAGTO_RESGATE), '') AS INT)").alias("dias_pagamento_resgate"),
    F.expr("nullif(trim(TP_DIA_PAGTO_RESGATE), '')").alias("tipo_dia_resgate"),
    numero("APLIC_MIN", 24, 2).alias("aplicacao_minima"),
    numero("TAXA_ADM", 12, 6).alias("taxa_administracao"),
    F.expr("nullif(trim(CLASSE_ANBIMA), '')").alias("classe_anbima_extrato"),
    F.expr("nullif(trim(CONDOM), '')").alias("condominio"),
    "_coleta_id",
)
extrato = primeiro_por(extrato, ["cnpj"], [F.col("data_competencia").desc_nulls_last(), F.col("_coleta_id").desc()]).drop("_coleta_id")
gravar(extrato, "silver", "fundo_extrato",
       "Extrato mais recente de cada classe: prazos de resgate (dias), fundo de cotas, aplicação mínima, taxa de administração")

# COMMAND ----------

diario = spark.table(tabela("bronze", "cvm_fi_inf_diario"))
cnpj_diario = F.coalesce(*[F.col(c) for c in ("CNPJ_FUNDO_CLASSE", "CNPJ_FUNDO") if c in diario.columns])
subclasse = F.col("ID_SUBCLASSE") if "ID_SUBCLASSE" in diario.columns else F.lit(None)
cota_diaria = diario.filter(F.coalesce(F.trim(subclasse), F.lit("")) == "").select(
    F.lpad(so_digitos(cnpj_diario), 14, "0").alias("cnpj"),
    data_iso("DT_COMPTC").alias("data"),
    numero("VL_QUOTA", 28, 12).alias("cota"),
    numero("VL_PATRIM_LIQ", 24, 2).alias("patrimonio_liquido"),
    F.expr("try_cast(nullif(trim(NR_COTST), '') AS BIGINT)").alias("cotistas"),
    numero("CAPTC_DIA", 24, 2).alias("captacao"),
    numero("RESG_DIA", 24, 2).alias("resgate"),
    "_coleta_id",
    "_arquivo_origem",
)
cota_diaria = primeiro_por(cota_diaria, ["cnpj", "data"], [F.col("_coleta_id").desc(), F.col("_arquivo_origem").desc()])
gravar(cota_diaria.drop("_arquivo_origem"), "silver", "fundo_cota_diaria",
       "Cota, patrimônio líquido e cotistas diários por classe (sem subclasses)")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Gold
# MAGIC
# MAGIC - `dias_resgate`: prazo total até o dinheiro cair na conta (`QT_DIA_PAGTO_RESGATE` do extrato; se faltar, o prazo de
# MAGIC   conversão). É o "D+" da escada de liquidez.
# MAGIC - `fundo_de_fundos`: o extrato diz se o fundo investe em cotas de outros; se não houver extrato, vale o cadastro.
# MAGIC - `administrador_segmento`: segmento prudencial (IF.data) do administrador, pelo CNPJ base. É o que define
# MAGIC   "instituição grande" para o fundo DI da reserva.

# COMMAND ----------

ultima_cota = primeiro_por(
    spark.table(tabela("silver", "fundo_cota_diaria")).filter("cota IS NOT NULL AND cota > 0"),
    ["cnpj"],
    [F.col("data").desc()],
).select(
    "cnpj",
    F.col("data").alias("data_ultima_cota"),
    F.col("patrimonio_liquido").alias("patrimonio_liquido_atual"),
    F.col("cotistas").alias("cotistas_atual"),
)
instituicoes = spark.table(tabela("gold", "dim_instituicao_financeira")).select(
    F.col("cnpj_base").alias("administrador_cnpj_base"), F.col("segmento_prudencial").alias("administrador_segmento")
)

dim_fundo = (
    spark.table(tabela("silver", "fundo_classe"))
    .filter((F.col("situacao") == "Em Funcionamento Normal") & (F.col("tipo_fundo") != "FII"))
    .join(spark.table(tabela("silver", "fundo_extrato")), "cnpj", "left")
    .join(ultima_cota, "cnpj", "left")
    .withColumn("administrador_cnpj_base", F.substring("administrador_cnpj", 1, 8))
    .join(instituicoes, "administrador_cnpj_base", "left")
    .select(
        "cnpj",
        "nome",
        normalizar_nome("nome").alias("nome_normalizado"),
        "tipo_fundo",
        "classificacao",
        "classificacao_anbima",
        "indicador_desempenho",
        (F.col("indicador_desempenho") == "DI de um dia").alias("referenciado_di"),
        F.coalesce("fundo_de_cotas", "classe_de_cotas").alias("fundo_de_fundos"),
        F.coalesce("dias_pagamento_resgate", "dias_conversao_resgate").alias("dias_resgate"),
        "tipo_dia_resgate",
        "data_inicio",
        F.round(F.months_between(F.current_date(), "data_inicio") / 12, 1).alias("anos_historico"),
        "exclusivo",
        "publico_alvo",
        "tributacao_longo_prazo",
        "forma_condominio",
        F.coalesce("patrimonio_liquido_atual", "patrimonio_liquido_cadastro").alias("patrimonio_liquido"),
        F.col("cotistas_atual").alias("cotistas"),
        "data_ultima_cota",
        "aplicacao_minima",
        "taxa_administracao",
        "administrador_cnpj",
        "administrador_nome",
        "administrador_segmento",
        "gestor_nome",
    )
)
gravar(dim_fundo, "gold", "dim_fundo",
       "Fundos (classes) em funcionamento, exceto FII: características usadas pelas regras 4.2 e 4.4")

# COMMAND ----------

cota_mensal = primeiro_por(
    spark.table(tabela("silver", "fundo_cota_diaria"))
    .filter("cota IS NOT NULL AND cota > 0")
    .withColumn("mes", F.last_day("data")),
    ["cnpj", "mes"],
    [F.col("data").desc()],
).join(spark.table(tabela("gold", "dim_fundo")).select("cnpj"), "cnpj", "inner").select(
    "cnpj", "mes", "data", "cota", "patrimonio_liquido", "cotistas"
)
gravar(cota_mensal, "gold", "fato_fundo_cota_mensal",
       "Última cota de cada mês por fundo (últimos 37 meses), para rentabilidade de 12/24/36 meses e gráfico")
