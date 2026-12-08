/**
 * Consultas às tabelas do Databricks. Cada função lê uma tabela do gold (ou de config) com
 * parâmetros; nenhuma guarda dado fora do Databricks, exceto as regras e os parâmetros, que ficam
 * 60 segundos em memória para não repetir a mesma consulta a cada análise.
 */

import "server-only";

import {
  carregarObjetivos,
  carregarParametros,
  carregarRegras,
  type Objetivo,
  type Parametros,
  type Regra,
} from "@/lib/engine";
import type { LinhaRegra } from "@/lib/engine/config";

import { consultar, tabela } from "./databricks";

// ---------------------------------------------------------------------------
// Configuração da filosofia
// ---------------------------------------------------------------------------

export interface Filosofia {
  regras: Regra[];
  parametros: Parametros;
  objetivos: Objetivo[];
  carregadaEm: string;
}

const VALIDADE_FILOSOFIA_MS = 60_000;
let filosofiaEmCache: { valor: Filosofia; expiraEm: number } | null = null;

export async function filosofia(): Promise<Filosofia> {
  if (filosofiaEmCache && filosofiaEmCache.expiraEm > Date.now()) return filosofiaEmCache.valor;
  const [regras, parametros, objetivos] = await Promise.all([
    consultar<LinhaRegra>(`SELECT * FROM ${tabela("config", "regras")}`),
    consultar<{ chave: string; valor: string }>(`SELECT chave, valor FROM ${tabela("config", "parametros")}`),
    consultar<{ codigo: string; ordem: number; nome: string; descricao: string }>(
      `SELECT codigo, ordem, nome, descricao FROM ${tabela("config", "objetivos")}`,
    ),
  ]);
  const valor: Filosofia = {
    regras: carregarRegras(regras),
    parametros: carregarParametros(parametros),
    objetivos: carregarObjetivos(objetivos),
    carregadaEm: new Date().toISOString(),
  };
  filosofiaEmCache = { valor, expiraEm: Date.now() + VALIDADE_FILOSOFIA_MS };
  return valor;
}

// ---------------------------------------------------------------------------
// Instituições financeiras
// ---------------------------------------------------------------------------

export interface LinhaInstituicao {
  cnpj_base: string;
  nome: string;
  segmento_prudencial: string | null;
  tipo_instituicao: string | null;
}

/** Normaliza como `normalizar_nome` do ETL: minúsculas, sem acento, só letras, números e espaço. */
export function normalizarNome(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Procura o emissor pelo apelido (ex.: "itau") e, se não achar, pelo nome como palavra inteira. */
export async function buscarInstituicao(candidatos: string[]): Promise<LinhaInstituicao | null> {
  const nomes = [...new Set(candidatos.map(normalizarNome).filter((n) => n.length >= 2))];
  if (!nomes.length) return null;

  const parametros = Object.fromEntries(nomes.map((n, i) => [`c${i}`, n]));
  const marcadores = nomes.map((_, i) => `:c${i}`).join(", ");
  const porApelido = await consultar<LinhaInstituicao>(
    `SELECT i.cnpj_base, i.nome, i.segmento_prudencial, i.tipo_instituicao
       FROM ${tabela("gold", "emissor_apelido")} a
       JOIN ${tabela("gold", "dim_instituicao_financeira")} i USING (cnpj_base)
      WHERE a.apelido IN (${marcadores})
      LIMIT 1`,
    parametros,
  );
  if (porApelido.length) return porApelido[0];

  for (const nome of nomes.filter((n) => n.length >= 3)) {
    // O nome precisa abrir o nome da instituição ("inter" → "banco inter s a"), para uma palavra
    // comum não casar no meio de outro nome ("pequeno" em "... de pequeno porte").
    // O nome normalizado só tem letras, números e espaços, então é seguro como expressão regular.
    const porNome = await consultar<LinhaInstituicao>(
      `SELECT cnpj_base, nome, segmento_prudencial, tipo_instituicao
         FROM ${tabela("gold", "dim_instituicao_financeira")}
        WHERE situacao = 'ATIVA'
          AND nome_normalizado RLIKE concat('^(banco |bco )?', :nome, '( |$)')
        ORDER BY CASE WHEN tipo_instituicao LIKE 'Banco%' OR tipo_instituicao LIKE 'Caixa%' THEN 0 ELSE 1 END,
                 length(nome)
        LIMIT 1`,
      { nome },
    );
    if (porNome.length) return porNome[0];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Tesouro Direto
// ---------------------------------------------------------------------------

export interface LinhaTitulo {
  id_titulo: string;
  nome_exibicao: string;
  tipo_titulo: string;
  indexador: string;
  juros_semestrais: boolean;
  categoria: string;
  data_vencimento: string;
  em_negociacao: boolean;
  taxa_compra: number | null;
  pu_base: number | null;
  data_preco: string | null;
}

const SQL_TITULO = (filtro: string) => `
  SELECT d.id_titulo, d.nome_exibicao, d.tipo_titulo, d.indexador, d.juros_semestrais, d.categoria,
         CAST(d.data_vencimento AS STRING) AS data_vencimento, d.em_negociacao,
         p.taxa_compra, p.pu_base, CAST(p.data AS STRING) AS data_preco
    FROM ${tabela("gold", "dim_titulo_publico")} d
    LEFT JOIN (
      SELECT id_titulo, max_by(taxa_compra, data) AS taxa_compra, max_by(pu_base, data) AS pu_base, max(data) AS data
        FROM ${tabela("gold", "fato_titulo_preco")}
       GROUP BY id_titulo
    ) p USING (id_titulo)
   WHERE ${filtro}
   ORDER BY d.em_negociacao DESC, d.data_vencimento`;

/** Título pelo tipo e pelo ano do nome (ex.: "Tesouro IPCA+" + 2035 → "Tesouro IPCA+ 2035"). */
export async function buscarTitulo(tipo: string, ano: number): Promise<LinhaTitulo | null> {
  const linhas = await consultar<LinhaTitulo>(SQL_TITULO("d.nome_exibicao = :nome"), { nome: `${tipo} ${ano}` });
  return linhas[0] ?? null;
}

/** Títulos do tipo ainda à venda (para sugerir os anos disponíveis). */
export async function titulosEmNegociacao(tipo: string): Promise<LinhaTitulo[]> {
  return consultar<LinhaTitulo>(SQL_TITULO("d.tipo_titulo = :tipo AND d.em_negociacao"), { tipo });
}

// ---------------------------------------------------------------------------
// Fundos
// ---------------------------------------------------------------------------

export interface LinhaFundo {
  cnpj: string;
  nome: string;
  tipo_fundo: string;
  classificacao: string | null;
  classificacao_anbima: string | null;
  referenciado_di: boolean | null;
  fundo_de_fundos: boolean | null;
  dias_resgate: number | null;
  anos_historico: number | null;
  patrimonio_liquido: number | null;
  cotistas: number | null;
  administrador_nome: string | null;
  administrador_segmento: string | null;
  gestor_nome: string | null;
  taxa_administracao: number | null;
  aplicacao_minima: number | null;
  publico_alvo: string | null;
  data_inicio: string | null;
}

const COLUNAS_FUNDO = `cnpj, nome, tipo_fundo, classificacao, classificacao_anbima, referenciado_di, fundo_de_fundos,
  dias_resgate, anos_historico, patrimonio_liquido, cotistas, administrador_nome, administrador_segmento, gestor_nome,
  taxa_administracao, aplicacao_minima, publico_alvo, CAST(data_inicio AS STRING) AS data_inicio`;

export async function buscarFundoPorCnpj(cnpj: string): Promise<LinhaFundo | null> {
  const linhas = await consultar<LinhaFundo>(
    `SELECT ${COLUNAS_FUNDO} FROM ${tabela("gold", "dim_fundo")} WHERE cnpj = :cnpj`,
    { cnpj },
  );
  return linhas[0] ?? null;
}

/**
 * Fundos cujo nome contém todas as palavras digitadas. Só os abertos ao público (não exclusivos);
 * entre eles, prefere os que informam o prazo de resgate e, depois, o de maior patrimônio.
 */
export async function buscarFundosPorNome(nome: string): Promise<{ escolhido: LinhaFundo | null; total: number }> {
  const palavras = normalizarNome(nome).split(" ").filter((p) => p.length >= 2).slice(0, 6);
  if (!palavras.length) return { escolhido: null, total: 0 };
  const condicoes = palavras.map((_, i) => `nome_normalizado RLIKE concat('(^| )', :p${i}, '( |$)')`).join(" AND ");
  const linhas = await consultar<LinhaFundo & { total: number }>(
    `SELECT ${COLUNAS_FUNDO}, count(*) OVER () AS total
       FROM ${tabela("gold", "dim_fundo")}
      WHERE ${condicoes} AND NOT coalesce(exclusivo, false)
      ORDER BY CASE WHEN dias_resgate IS NULL THEN 1 ELSE 0 END, patrimonio_liquido DESC NULLS LAST
      LIMIT 1`,
    Object.fromEntries(palavras.map((p, i) => [`p${i}`, p])),
  );
  return { escolhido: linhas[0] ?? null, total: linhas[0]?.total ?? 0 };
}

// ---------------------------------------------------------------------------
// FIIs e ações (por ticker) e empresas (por nome, para crédito privado)
// ---------------------------------------------------------------------------

export interface LinhaFii {
  ticker: string;
  cnpj: string;
  nome: string;
  segmento: string | null;
  tipo: string;
  tipo_descricao: string;
  n_imoveis: number;
  n_ufs: number;
  ufs: string[] | null;
  n_imoveis_sem_uf: number | null;
  pct_maior_inquilino: number | null;
  n_inquilinos_informados: number | null;
  vacancia_media: number | null;
  cotistas: number | null;
  patrimonio_liquido: number | null;
  valor_patrimonial_cota: number | null;
  pct_imoveis: number | null;
  pct_papel: number | null;
  anos_historico: number | null;
  data_trimestre: string | null;
  gestor_nome: string | null;
  administrador_nome: string | null;
}

export interface LinhaAcao {
  ticker: string;
  cnpj: string;
  empresa: string;
  especie: string;
  setor: string | null;
  segmento_listagem: string | null;
  lucro_positivo: boolean | null;
  roe: number | null;
  p_l: number | null;
  lpa: number | null;
  valor_mercado: number | null;
  receita: number | null;
  lucro_controladores: number | null;
  data_balanco: string | null;
}

export interface LinhaDy {
  ticker: string;
  preco: number;
  data_preco: string;
  proventos_12m: number;
  pagamentos_12m: number;
  dy_12m: number;
}

export async function buscarPorTicker(
  ticker: string,
): Promise<{ fii: LinhaFii | null; acao: LinhaAcao | null; dy: LinhaDy | null }> {
  const [fiis, acoes, dys] = await Promise.all([
    consultar<LinhaFii>(
      `SELECT ticker, cnpj, nome, segmento, tipo, tipo_descricao, n_imoveis, n_ufs, ufs, n_imoveis_sem_uf,
              pct_maior_inquilino, n_inquilinos_informados, vacancia_media, cotistas, patrimonio_liquido,
              valor_patrimonial_cota, pct_imoveis, pct_papel, anos_historico, CAST(data_trimestre AS STRING) AS data_trimestre,
              gestor_nome, administrador_nome
         FROM ${tabela("gold", "dim_fii")} WHERE ticker = :ticker`,
      { ticker },
    ),
    consultar<LinhaAcao>(
      `SELECT ticker, cnpj, empresa, especie, setor, segmento_listagem, lucro_positivo, roe, p_l, lpa, valor_mercado,
              receita, lucro_controladores, CAST(data_balanco AS STRING) AS data_balanco
         FROM ${tabela("gold", "dim_acao")} WHERE ticker = :ticker`,
      { ticker },
    ),
    consultar<LinhaDy>(
      `SELECT ticker, preco, CAST(data_preco AS STRING) AS data_preco, proventos_12m, pagamentos_12m, dy_12m
         FROM ${tabela("gold", "dy_12m")} WHERE ticker = :ticker`,
      { ticker },
    ),
  ]);
  return { fii: fiis[0] ?? null, acao: acoes[0] ?? null, dy: dys[0] ?? null };
}

/**
 * Ticker pelo nome da empresa ou do FII (quando a pessoa digita "Petrobras" em vez de "PETR4").
 * Todas as palavras precisam aparecer no nome; entre as ações, prefere a ON.
 */
export async function buscarTickerPorNome(nome: string): Promise<string | null> {
  const palavras = normalizarNome(nome).split(" ").filter((p) => p.length >= 3).slice(0, 4);
  if (!palavras.length) return null;
  const condicoes = palavras.map((_, i) => `nome_normalizado RLIKE concat('(^| )', :p${i}, '( |$)')`).join(" AND ");
  const parametros = Object.fromEntries(palavras.map((p, i) => [`p${i}`, p]));
  const linhas = await consultar<{ ticker: string }>(
    `SELECT ticker FROM (
       SELECT ticker, 0 AS ordem, CASE especie WHEN 'ON' THEN 0 WHEN 'PN' THEN 1 ELSE 2 END AS especie_ordem,
              valor_mercado AS tamanho
         FROM ${tabela("gold", "dim_acao")} WHERE ${condicoes} AND preco IS NOT NULL
       UNION ALL
       SELECT ticker, 1, 0, patrimonio_liquido FROM ${tabela("gold", "dim_fii")} WHERE ${condicoes}
     ) ORDER BY ordem, tamanho DESC NULLS LAST, especie_ordem
     LIMIT 1`,
    parametros,
  );
  return linhas[0]?.ticker ?? null;
}

/** Empresa listada pelo nome (para o emissor de debênture, CRI ou CRA). */
export async function buscarEmpresa(nome: string): Promise<{ empresa: string; valor_mercado: number | null } | null> {
  const palavras = normalizarNome(nome).split(" ").filter((p) => p.length >= 3).slice(0, 4);
  if (!palavras.length) return null;
  const condicoes = palavras.map((_, i) => `nome_normalizado RLIKE concat('(^| )', :p${i}, '( |$)')`).join(" AND ");
  const linhas = await consultar<{ empresa: string; valor_mercado: number | null }>(
    `SELECT empresa, max(valor_mercado) AS valor_mercado
       FROM ${tabela("gold", "dim_acao")}
      WHERE ${condicoes}
      GROUP BY empresa
      ORDER BY valor_mercado DESC NULLS LAST
      LIMIT 1`,
    Object.fromEntries(palavras.map((p, i) => [`p${i}`, p])),
  );
  return linhas[0] ?? null;
}

// ---------------------------------------------------------------------------
// Rentabilidade e gráfico
// ---------------------------------------------------------------------------

export interface LinhaRentabilidade {
  janela_meses: number;
  benchmark: string;
  rentabilidade: number;
  rentabilidade_benchmark: number;
  pct_do_benchmark: number | null;
  data_inicio: string;
  data_fim: string;
}

export interface LinhaSerie {
  mes: string;
  benchmark: string;
  valor_ativo: number;
  valor_benchmark: number | null;
}

export async function rentabilidades(tipoAtivo: string, idAtivo: string): Promise<LinhaRentabilidade[]> {
  return consultar<LinhaRentabilidade>(
    `SELECT janela_meses, benchmark, rentabilidade, rentabilidade_benchmark, pct_do_benchmark,
            CAST(data_inicio AS STRING) AS data_inicio, CAST(data_fim AS STRING) AS data_fim
       FROM ${tabela("gold", "rentabilidade_janela")}
      WHERE tipo_ativo = :tipo AND id_ativo = :id
      ORDER BY janela_meses`,
    { tipo: tipoAtivo, id: idAtivo },
  );
}

export async function serieMensal(tipoAtivo: string, idAtivo: string): Promise<LinhaSerie[]> {
  return consultar<LinhaSerie>(
    `SELECT CAST(mes AS STRING) AS mes, benchmark, valor_ativo, valor_benchmark
       FROM ${tabela("gold", "serie_mensal")}
      WHERE tipo_ativo = :tipo AND id_ativo = :id
      ORDER BY mes`,
    { tipo: tipoAtivo, id: idAtivo },
  );
}

/**
 * Variação mensal de um benchmark do SGS (CDI ou IPCA) nos últimos 37 meses, para simular a
 * rentabilidade de um título bancário que não tem histórico próprio.
 */
export async function benchmarkMensal(indice: "CDI" | "IPCA"): Promise<{ mes: string; fator: number }[]> {
  return consultar<{ mes: string; fator: number }>(
    `SELECT CAST(last_day(data) AS STRING) AS mes, exp(sum(ln(fator))) AS fator
       FROM ${tabela("gold", "fato_benchmark")}
      WHERE indice = :indice AND data > add_months(last_day(current_date()), -37)
      GROUP BY last_day(data)
      ORDER BY mes`,
    { indice },
  );
}

/** Ping no warehouse: acorda o SQL Warehouse serverless antes da primeira análise. */
export async function aquecer(): Promise<{ ok: boolean }> {
  const [linha] = await consultar<{ ok: number }>("SELECT 1 AS ok");
  return { ok: linha?.ok === 1 };
}
