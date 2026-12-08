# Databricks notebook source
# MAGIC %md
# MAGIC # 23 · Fundos imobiliários (CVM)
# MAGIC
# MAGIC | Camada | Tabela | Conteúdo |
# MAGIC | --- | --- | --- |
# MAGIC | bronze | `cvm_fii_mensal_geral` / `_complemento` / `_ativo_passivo` | Informe mensal, como texto |
# MAGIC | bronze | `cvm_fii_trimestral_imovel` / `_inquilino` | Informe trimestral: imóveis e inquilinos, como texto |
# MAGIC | silver | `fii_mensal` | FII × mês: ticker, segmento, cotistas, PL e composição do ativo |
# MAGIC | silver | `fii_imovel` | FII × trimestre × imóvel: classe, endereço, estado (UF), vacância |
# MAGIC | silver | `fii_inquilino` | FII × trimestre × linha de inquilino: setor e participação na receita |
# MAGIC | gold | `dim_fii` | Um FII negociado em bolsa por ticker: tipo, imóveis, estados, concentração de inquilinos, gestora e administrador |
# MAGIC
# MAGIC **Ticker:** vem do ISIN da cota (`BR` + 4 letras + `CTF` + 3 caracteres → 4 letras + `11`).
# MAGIC
# MAGIC **Tipo do FII** (parâmetro `fii_tipo_pct_minimo`, padrão 50% do total investido):
# MAGIC `TIJOLO` se imóveis dominam, `DESENVOLVIMENTO` se a maior parte dos imóveis está em construção ou é para venda,
# MAGIC `PAPEL` se CRI, LCI e similares dominam, `FOF` se cotas de outros FIIs dominam, `AGRO` se o cadastro da CVM
# MAGIC registra o fundo como FIAGRO ou se o segmento é agro (o tipo AGRO vem antes dos outros),
# MAGIC `HIBRIDO` nos demais casos.
# MAGIC
# MAGIC **Estado de cada imóvel:** sigla de UF encontrada no endereço (texto livre). Imóveis sem sigla reconhecível
# MAGIC ficam sem UF e não contam para o número de estados.

# COMMAND ----------

# MAGIC %run ./_comum

# COMMAND ----------

PARAM = parametros()
PCT_TIPO = float(PARAM["fii_tipo_pct_minimo"])
UFS = "AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO".split()

# COMMAND ----------

# MAGIC %md
# MAGIC ## Bronze

# COMMAND ----------

mensal = extrair_zips("cvm_fii_mensal", r"inf_mensal_fii_(geral|complemento|ativo_passivo)_\d{4}\.csv")
for parte in ("geral", "complemento", "ativo_passivo"):
    gravar(ler_csvs([a for a in mensal if f"_{parte}_" in a[1]]), "bronze", f"cvm_fii_mensal_{parte}",
           f"Informe mensal de FII ({parte}), como veio da CVM")

trimestral = extrair_zips(
    "cvm_fii_trimestral", r"inf_trimestral_fii_(imovel|imovel_renda_acabado_inquilino)_\d{4}\.csv"
)
gravar(ler_csvs([a for a in trimestral if "_imovel_2" in a[1]]), "bronze", "cvm_fii_trimestral_imovel",
       "Informe trimestral de FII: imóveis, como veio da CVM")
gravar(ler_csvs([a for a in trimestral if "_inquilino_" in a[1]]), "bronze", "cvm_fii_trimestral_inquilino",
       "Informe trimestral de FII: inquilinos dos imóveis para renda acabados, como veio da CVM")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Silver

# COMMAND ----------


def versao_mais_recente(df, chaves):
    """O mesmo informe pode ser reenviado; fica a maior versão (e a coleta mais recente)."""
    return primeiro_por(
        df, chaves, [F.expr("try_cast(Versao AS INT)").desc_nulls_last(), F.col("_coleta_id").desc()]
    )


chave_mensal = ["CNPJ_Fundo_Classe", "Data_Referencia"]
geral = versao_mais_recente(spark.table(tabela("bronze", "cvm_fii_mensal_geral")), chave_mensal)
complemento = versao_mais_recente(spark.table(tabela("bronze", "cvm_fii_mensal_complemento")), chave_mensal)
ativo = versao_mais_recente(spark.table(tabela("bronze", "cvm_fii_mensal_ativo_passivo")), chave_mensal)


def valor(coluna):
    return F.coalesce(numero(coluna, 24, 2), F.lit(0).cast("decimal(24,2)"))


fii_mensal = (
    geral.alias("g")
    .join(complemento.alias("c"), chave_mensal, "left")
    .join(ativo.alias("a"), chave_mensal, "left")
    .select(
        F.lpad(so_digitos("CNPJ_Fundo_Classe"), 14, "0").alias("cnpj"),
        data_iso("Data_Referencia").alias("data_referencia"),
        F.trim("g.Nome_Fundo_Classe").alias("nome"),
        F.upper(F.trim("g.Codigo_ISIN")).alias("isin"),
        F.expr(r"nullif(regexp_extract(upper(trim(g.Codigo_ISIN)), '^BR([A-Z]{4})CTF[0-9A-Z]{3}$', 1), '')").alias("codigo"),
        F.expr("nullif(trim(g.Segmento_Atuacao), '')").alias("segmento"),
        F.expr("nullif(trim(g.Mandato), '')").alias("mandato"),
        F.expr("nullif(trim(g.Tipo_Gestao), '')").alias("tipo_gestao"),
        (F.col("g.Mercado_Negociacao_Bolsa") == "S").alias("negociado_em_bolsa"),
        data_iso("g.Data_Funcionamento").alias("data_funcionamento"),
        F.expr("try_cast(nullif(trim(c.Total_Numero_Cotistas), '') AS BIGINT)").alias("cotistas"),
        numero("c.Patrimonio_Liquido", 24, 2).alias("patrimonio_liquido"),
        numero("c.Cotas_Emitidas", 24, 4).alias("cotas_emitidas"),
        numero("c.Valor_Patrimonial_Cotas", 24, 8).alias("valor_patrimonial_cota"),
        numero("c.Percentual_Dividend_Yield_Mes", 12, 8).alias("dy_mes_sobre_pl"),
        valor("a.Total_Investido").alias("total_investido"),
        valor("a.Direitos_Bens_Imoveis").alias("imoveis"),
        valor("a.Terrenos").alias("terrenos"),
        valor("a.Imoveis_Renda_Acabados").alias("imoveis_renda_acabados"),
        valor("a.Imoveis_Renda_Construcao").alias("imoveis_renda_construcao"),
        valor("a.Imoveis_Venda_Acabados").alias("imoveis_venda_acabados"),
        valor("a.Imoveis_Venda_Construcao").alias("imoveis_venda_construcao"),
        (valor("a.CRI") + valor("a.CRI_CRA") + valor("a.LCI") + valor("a.LCI_LCA") + valor("a.LIG")
         + valor("a.Letras_Hipotecarias")).alias("papel"),
        valor("a.FII").alias("cotas_fii"),
    )
    .withColumn("ticker", F.when(F.col("codigo").isNotNull(), F.concat("codigo", F.lit("11"))))
    .drop("codigo")
)
gravar(fii_mensal, "silver", "fii_mensal",
       "Informe mensal de FII tratado: ticker (do ISIN), segmento, cotistas, PL e composição do ativo em R$")

# COMMAND ----------

re_uf = r"(?<![A-Za-z])(" + "|".join(UFS) + r")(?![A-Za-z])"
imovel = versao_mais_recente(
    spark.table(tabela("bronze", "cvm_fii_trimestral_imovel")), ["CNPJ_Fundo_Classe", "Data_Referencia", "Nome_Imovel", "Endereco"]
)
# A última sigla de UF no endereço costuma ser o estado ("..., São Paulo - SP").
fii_imovel = imovel.select(
    F.lpad(so_digitos("CNPJ_Fundo_Classe"), 14, "0").alias("cnpj"),
    data_iso("Data_Referencia").alias("data_referencia"),
    F.trim("Classe").alias("classe"),
    F.trim("Nome_Imovel").alias("nome_imovel"),
    F.trim("Endereco").alias("endereco"),
    # Endereço sem sigla de UF dá lista vazia; try_element_at devolve nulo em vez de erro.
    F.expr(f"try_element_at(regexp_extract_all(upper(Endereco), '{re_uf}', 1), -1)").alias("uf"),
    numero("Area", 20, 2).alias("area"),
    F.expr("try_cast(nullif(trim(Numero_Unidades), '') AS INT)").alias("unidades"),
    numero("Percentual_Vacancia", 12, 8).alias("vacancia"),
    numero("Percentual_Inadimplencia", 12, 8).alias("inadimplencia"),
    numero("Percentual_Receitas_FII", 12, 8).alias("pct_receitas_fii"),
)
gravar(fii_imovel, "silver", "fii_imovel", "Imóveis de cada FII por trimestre, com o estado (UF) tirado do endereço")

inquilino = spark.table(tabela("bronze", "cvm_fii_trimestral_inquilino"))
inquilino = inquilino.withColumn("_versao", F.expr("try_cast(Versao AS INT)"))
maior_versao = inquilino.groupBy("CNPJ_Fundo_Classe", "Data_Referencia").agg(F.max("_versao").alias("_max"))
fii_inquilino = (
    inquilino.join(maior_versao, ["CNPJ_Fundo_Classe", "Data_Referencia"])
    .filter(F.col("_versao") == F.col("_max"))
    .select(
        F.lpad(so_digitos("CNPJ_Fundo_Classe"), 14, "0").alias("cnpj"),
        data_iso("Data_Referencia").alias("data_referencia"),
        F.trim("Nome_Imovel").alias("nome_imovel"),
        F.trim("Setor_Atuacao").alias("setor"),
        numero("Percentual_Receita_Imovel", 12, 8).alias("pct_receita_imovel"),
        numero("Percentual_Receitas_FII", 12, 8).alias("pct_receitas_fii"),
    )
)
gravar(fii_inquilino, "silver", "fii_inquilino",
       "Linhas de inquilino por imóvel e trimestre: setor e participação na receita do imóvel e do FII")

# COMMAND ----------

# MAGIC %md
# MAGIC ## Gold
# MAGIC
# MAGIC - Informe mensal: o mais recente de cada FII com ticker e negociado em bolsa.
# MAGIC - Imóveis e inquilinos: o trimestre mais recente de cada FII. Contam só os imóveis para renda acabados.
# MAGIC - `pct_maior_inquilino`: maior participação de uma linha de inquilino na receita do FII. Quando o fundo não informa
# MAGIC   (todas as linhas com 0%, como fazem shoppings), fica nulo.

# COMMAND ----------

mensal_atual = primeiro_por(
    spark.table(tabela("silver", "fii_mensal")).filter("ticker IS NOT NULL AND negociado_em_bolsa"),
    ["cnpj"],
    [F.col("data_referencia").desc()],
)
# Se dois CNPJs apontam para o mesmo ticker, fica o de informe mais recente.
mensal_atual = primeiro_por(mensal_atual, ["ticker"], [F.col("data_referencia").desc()])

trimestre = (
    spark.table(tabela("silver", "fii_imovel")).groupBy("cnpj").agg(F.max("data_referencia").alias("data_trimestre"))
)
imoveis_renda = (
    spark.table(tabela("silver", "fii_imovel"))
    .join(trimestre, "cnpj")
    .filter((F.col("data_referencia") == F.col("data_trimestre")) & F.col("classe").startswith("Imóveis para renda acabados"))
    .groupBy("cnpj", "data_trimestre")
    .agg(
        F.countDistinct("nome_imovel").alias("n_imoveis"),
        F.countDistinct("uf").alias("n_ufs"),
        F.sort_array(F.collect_set("uf")).alias("ufs"),
        F.sum(F.when(F.col("uf").isNull(), 1).otherwise(0)).alias("n_imoveis_sem_uf"),
        F.avg("vacancia").alias("vacancia_media"),
    )
)
inquilinos = (
    spark.table(tabela("silver", "fii_inquilino"))
    .join(trimestre, "cnpj")
    .filter(F.col("data_referencia") == F.col("data_trimestre"))
    .groupBy("cnpj")
    .agg(
        F.max("pct_receitas_fii").alias("_maior"),
        F.sum(F.when(F.col("pct_receitas_fii") > 0, 1).otherwise(0)).alias("n_inquilinos_informados"),
    )
    .select(
        "cnpj",
        F.when(F.col("_maior") > 0, F.col("_maior")).alias("pct_maior_inquilino"),
        "n_inquilinos_informados",
    )
)

total = F.when(F.col("total_investido") > 0, F.col("total_investido"))
pct_imoveis = (F.col("imoveis") / total).cast("double")
pct_papel = (F.col("papel") / total).cast("double")
pct_fii = (F.col("cotas_fii") / total).cast("double")
em_desenvolvimento = (
    F.col("imoveis_renda_construcao") + F.col("imoveis_venda_acabados") + F.col("imoveis_venda_construcao") + F.col("terrenos")
)
pct_desenvolvimento = (em_desenvolvimento / F.when(F.col("imoveis") > 0, F.col("imoveis"))).cast("double")

tipo = (
    # Agro: pelo tipo regulatório no cadastro da CVM (FIAGRO) ou pelo segmento informado no informe mensal.
    # Os Fiagros declaram segmento "Outros" e carteira de CRA, então sem o cadastro pareceriam FII de papel.
    F.when(
        (F.col("tipo_fundo_cvm") == "FIAGRO") | F.lower(F.coalesce("segmento", F.lit(""))).contains("agro"),
        "AGRO",
    )
    .when((pct_imoveis >= PCT_TIPO) & (pct_desenvolvimento >= PCT_TIPO), "DESENVOLVIMENTO")
    .when(pct_imoveis >= PCT_TIPO, "TIJOLO")
    .when(pct_papel >= PCT_TIPO, "PAPEL")
    .when(pct_fii >= PCT_TIPO, "FOF")
    .otherwise("HIBRIDO")
)
DESCRICAO_TIPO = {
    "TIJOLO": "tijolo (imóveis para renda)",
    "DESENVOLVIMENTO": "desenvolvimento (imóveis em construção ou para venda)",
    "PAPEL": "papel (CRI, LCI e similares)",
    "FOF": "fundo de fundos",
    "AGRO": "agro",
    "HIBRIDO": "híbrido",
}
descricao_tipo = F.create_map(*[x for par in DESCRICAO_TIPO.items() for x in (F.lit(par[0]), F.lit(par[1]))])

# Gestora e administrador pelo cadastro de fundos da CVM (silver.fundo_classe, task fundos). Servem para
# associar o logo da gestora ao FII na aplicação.
gestao = (
    spark.table(tabela("silver", "fundo_classe"))
    .where(F.col("cnpj_fundo").isNotNull())
    .groupBy(F.col("cnpj_fundo").alias("cnpj"))
    .agg(
        F.first("gestor_nome", ignorenulls=True).alias("gestor_nome"),
        F.first("administrador_nome", ignorenulls=True).alias("administrador_nome"),
        # FIAGRO quando alguma classe do fundo é registrada como Fiagro (regra 4.5: agro fica de fora).
        F.max(F.when(F.col("tipo_fundo") == "FIAGRO", "FIAGRO")).alias("tipo_fundo_cvm"),
    )
)

dim_fii = (
    mensal_atual.join(gestao, "cnpj", "left")
    .withColumn("tipo", tipo)
    .join(imoveis_renda, "cnpj", "left")
    .join(inquilinos, "cnpj", "left")
    .select(
        "ticker",
        "cnpj",
        "nome",
        normalizar_nome("nome").alias("nome_normalizado"),
        "isin",
        "segmento",
        "tipo",
        descricao_tipo[F.col("tipo")].alias("tipo_descricao"),
        F.round(pct_imoveis, 4).alias("pct_imoveis"),
        F.round(pct_papel, 4).alias("pct_papel"),
        F.round(pct_fii, 4).alias("pct_cotas_fii"),
        F.round(pct_desenvolvimento, 4).alias("pct_desenvolvimento_dos_imoveis"),
        F.coalesce("n_imoveis", F.lit(0)).alias("n_imoveis"),
        F.coalesce("n_ufs", F.lit(0)).alias("n_ufs"),
        "ufs",
        "n_imoveis_sem_uf",
        "pct_maior_inquilino",
        "n_inquilinos_informados",
        F.round("vacancia_media", 4).alias("vacancia_media"),
        "cotistas",
        "patrimonio_liquido",
        "valor_patrimonial_cota",
        "data_funcionamento",
        F.round(F.months_between(F.current_date(), "data_funcionamento") / 12, 1).alias("anos_historico"),
        F.col("data_referencia").alias("data_informe_mensal"),
        "data_trimestre",
        "gestor_nome",
        "administrador_nome",
    )
)
gravar(dim_fii, "gold", "dim_fii",
       "FIIs negociados em bolsa: tipo, número de imóveis e estados, concentração de inquilinos (regras 4.5), gestora e administrador")
