-- Infraestrutura do Unity Catalog usada pelo ETL. Idempotente: pode rodar quantas vezes quiser.
-- O coletor (etl/coleta.py) executa este arquivo pelo SQL Warehouse antes de enviar os arquivos,
-- trocando {catalogo} pelo nome do catálogo. Cada comando é separado por ponto e vírgula,
-- então não use ponto e vírgula dentro dos comentários (COMMENT '...').
--
-- O catálogo é criado por SQL porque, no Databricks Free Edition, a API de catálogos exige um
-- local de armazenamento, enquanto o CREATE CATALOG em SQL usa o armazenamento padrão da conta.

CREATE CATALOG IF NOT EXISTS {catalogo}
  COMMENT 'Desafio Recomendador de Ativos';

CREATE SCHEMA IF NOT EXISTS {catalogo}.bronze
  COMMENT 'Dados brutos, exatamente como vieram das fontes, mais metadados da coleta';

CREATE SCHEMA IF NOT EXISTS {catalogo}.silver
  COMMENT 'Dados tratados: tipos corretos, sem duplicidade, nomes padronizados';

CREATE SCHEMA IF NOT EXISTS {catalogo}.gold
  COMMENT 'Tabelas prontas para consulta pela aplicação';

CREATE SCHEMA IF NOT EXISTS {catalogo}.config
  COMMENT 'Regras, parâmetros e tabelas de referência curadas';

CREATE SCHEMA IF NOT EXISTS {catalogo}.ops
  COMMENT 'Operação do ETL: checagens de qualidade e execuções';

CREATE VOLUME IF NOT EXISTS {catalogo}.bronze.landing
  COMMENT 'Arquivos brutos enviados pelo coletor, organizados por fonte e por coleta';

CREATE VOLUME IF NOT EXISTS {catalogo}.bronze.extraido
  COMMENT 'CSVs extraídos dos zips da landing, para o Spark ler, com a mesma organização de pastas';
