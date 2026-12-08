/**
 * Busca no Databricks os dados do ativo que o parser identificou: banco emissor, título do
 * Tesouro, fundo, FII, ação ou empresa emissora. Devolve os dados no formato do motor de regras
 * (`DadosResolvidos`) e as referências para o gráfico e a tabela de fundamentos.
 */

import "server-only";

import type { Classe, DadosResolvidos, Indexador, Interpretacao } from "@/lib/engine";

import {
  buscarEmpresa,
  buscarFundoPorCnpj,
  buscarFundosPorNome,
  buscarInstituicao,
  buscarPorTicker,
  buscarTickerPorNome,
  buscarTitulo,
  rentabilidades,
  titulosEmNegociacao,
  type LinhaAcao,
  type LinhaDy,
  type LinhaFii,
  type LinhaFundo,
  type LinhaInstituicao,
  type LinhaRentabilidade,
  type LinhaTitulo,
} from "./consultas";

/** Ativo encontrado na base, com a chave para buscar a série do gráfico em `gold.serie_mensal`. */
export interface AtivoEncontrado {
  tipo: "FII" | "ACAO" | "FUNDO" | "TITULO_PUBLICO";
  id: string;
  nome: string;
}

export interface Resolucao {
  dados: DadosResolvidos;
  avisos: string[];
  ativo: AtivoEncontrado | null;
  /** Linhas originais do gold, para a tabela de fundamentos. */
  linhas: {
    instituicao?: LinhaInstituicao | null;
    titulo?: LinhaTitulo | null;
    fundo?: LinhaFundo | null;
    fii?: LinhaFii | null;
    acao?: LinhaAcao | null;
    dy?: LinhaDy | null;
    empresa?: { empresa: string; valor_mercado: number | null } | null;
  };
  rentabilidades: LinhaRentabilidade[];
  /** Tabelas do Databricks consultadas; vão no campo `fontes` da API, não na tela. */
  fontes: string[];
}

function paraFii(f: LinhaFii, dy: LinhaDy | null): NonNullable<DadosResolvidos["fii"]> {
  return {
    ticker: f.ticker,
    nome: f.nome,
    tipo: f.tipo,
    tipoDescricao: f.tipo_descricao,
    segmento: f.segmento,
    nImoveis: f.n_imoveis,
    nUfs: f.n_ufs,
    ufs: f.ufs ?? [],
    pctMaiorInquilino: f.pct_maior_inquilino,
    vacanciaMedia: f.vacancia_media,
    cotistas: f.cotistas,
    patrimonioLiquido: f.patrimonio_liquido,
    dy12m: dy?.dy_12m ?? null,
    preco: dy?.preco ?? null,
  };
}

function paraAcao(a: LinhaAcao, dy: LinhaDy | null): NonNullable<DadosResolvidos["acao"]> {
  return {
    ticker: a.ticker,
    empresa: a.empresa,
    especie: a.especie,
    setor: a.setor,
    segmentoListagem: a.segmento_listagem,
    lucroPositivo: a.lucro_positivo,
    roe: a.roe,
    pL: a.p_l,
    valorMercado: a.valor_mercado,
    dy12m: dy?.dy_12m ?? null,
    preco: dy?.preco ?? null,
  };
}

function paraFundo(f: LinhaFundo, rent: LinhaRentabilidade[]): NonNullable<DadosResolvidos["fundo"]> {
  const pctCdiPorJanela: Record<number, number> = {};
  for (const r of rent) {
    if (r.benchmark === "CDI" && r.pct_do_benchmark !== null) pctCdiPorJanela[r.janela_meses] = r.pct_do_benchmark;
  }
  return {
    cnpj: f.cnpj,
    nome: f.nome,
    tipoFundo: f.tipo_fundo,
    classificacao: f.classificacao,
    classificacaoAnbima: f.classificacao_anbima,
    referenciadoDi: Boolean(f.referenciado_di),
    fundoDeFundos: f.fundo_de_fundos,
    diasResgate: f.dias_resgate,
    anosHistorico: f.anos_historico,
    patrimonioLiquido: f.patrimonio_liquido,
    cotistas: f.cotistas,
    administradorNome: f.administrador_nome,
    administradorSegmento: f.administrador_segmento,
    taxaAdministracao: f.taxa_administracao,
    pctCdiPorJanela,
  };
}

function paraTitulo(t: LinhaTitulo): NonNullable<DadosResolvidos["titulo"]> {
  return {
    idTitulo: t.id_titulo,
    nomeExibicao: t.nome_exibicao,
    tipoTitulo: t.tipo_titulo,
    indexador: t.indexador as Indexador,
    jurosSemestrais: t.juros_semestrais,
    categoria: t.categoria,
    dataVencimento: t.data_vencimento,
    emNegociacao: t.em_negociacao,
    taxaCompra: t.taxa_compra,
    puBase: t.pu_base,
    dataPreco: t.data_preco,
  };
}

const anoDoNome = (t: LinhaTitulo) => t.nome_exibicao.match(/(\d{4})$/)?.[1] ?? t.data_vencimento.slice(0, 4);

export async function resolver(interp: Interpretacao): Promise<Resolucao> {
  const r: Resolucao = { dados: {}, avisos: [], ativo: null, linhas: {}, rentabilidades: [], fontes: [] };
  const classe: Classe | null = interp.classe;

  // Palavras de tipo digitadas com erro ("tesoro", "debentur") foram corrigidas pelo parser: avisa.
  if (interp.correcoes.length) {
    r.avisos.push(`Corrigi ${interp.correcoes.map((c) => `“${c.de}” para “${c.para}”`).join(", ")}.`);
  }

  // Sem ticker nem CNPJ: o texto pode ser o nome de uma empresa, de um FII ou de um fundo ("Petrobras",
  // "ação Vale", "FII Kinea Rendimentos", "BB Renda Fixa Curto Prazo"). A busca tolera letra faltando,
  // acento e erro de digitação, e a resposta avisa quando o nome não casou exato.
  let ticker = interp.ticker;
  let procurarFundoPorNome = classe === "FUNDO";
  const nomeDigitado = interp.nomesCandidatos[0];
  if (!ticker && !interp.cnpj && (classe === null || classe === "ACAO" || classe === "FII") && nomeDigitado) {
    r.fontes.push("gold.dim_acao", "gold.dim_fii");
    const achado = await buscarTickerPorNome(nomeDigitado, classe === "ACAO" || classe === "FII" ? classe : null);
    if (achado) {
      ticker = achado.ticker;
      r.avisos.push(
        achado.exato
          ? `Entendi "${interp.textoOriginal}" como ${achado.nome} (${achado.ticker}).`
          : `Não achei "${nomeDigitado}" exatamente; entendi como ${achado.nome} (${achado.ticker}). Se não for este, digite o ticker.`,
      );
    } else if (classe === null) {
      procurarFundoPorNome = true;
    }
  }

  // Ticker: FII ou ação (a base decide qual)
  if (ticker && (classe === null || classe === "FII" || classe === "ACAO")) {
    const { fii, acao, dy } = await buscarPorTicker(ticker);
    r.fontes.push("gold.dim_fii", "gold.dim_acao", "gold.dy_12m");
    r.linhas.dy = dy;
    if (fii) {
      r.dados.fii = paraFii(fii, dy);
      r.linhas.fii = fii;
      r.ativo = { tipo: "FII", id: fii.ticker, nome: fii.nome };
    } else if (acao) {
      r.dados.acao = paraAcao(acao, dy);
      r.linhas.acao = acao;
      r.ativo = { tipo: "ACAO", id: acao.ticker, nome: acao.empresa };
    }
  }

  // Fundo por CNPJ ou por nome
  if (!r.ativo && (interp.cnpj || procurarFundoPorNome)) {
    r.fontes.push("gold.dim_fundo", "gold.rentabilidade_janela");
    let fundo: LinhaFundo | null = null;
    if (interp.cnpj) fundo = await buscarFundoPorCnpj(interp.cnpj);
    if (!fundo && nomeDigitado) {
      const busca = await buscarFundosPorNome(nomeDigitado, interp.textoOriginal, /\b(di|referenciado)\b/.test(interp.textoNormalizado));
      fundo = busca.escolhido;
      if (fundo && !busca.exato) {
        r.avisos.push(`Não achei "${nomeDigitado}" exatamente; entendi como o fundo ${fundo.nome}. Se não for este, digite o nome completo ou o CNPJ.`);
      } else if (fundo && busca.total > 1 && fundo.nome.toLowerCase() !== interp.textoOriginal.trim().toLowerCase()) {
        r.avisos.push(
          `Encontrei ${busca.total} fundos com "${nomeDigitado}" no nome; analisei o maior entre os que informam o prazo de resgate. Para outro, digite o nome completo ou o CNPJ.`,
        );
      } else if (fundo && classe === null) {
        r.avisos.push(`Entendi "${interp.textoOriginal}" como o fundo ${fundo.nome}.`);
      }
    }
    if (fundo) {
      r.rentabilidades = await rentabilidades("FUNDO", fundo.cnpj);
      r.dados.fundo = paraFundo(fundo, r.rentabilidades);
      r.linhas.fundo = fundo;
      r.ativo = { tipo: "FUNDO", id: fundo.cnpj, nome: fundo.nome };
    }
  }

  // Título público: tipo + ano do nome
  if (classe === "TITULO_PUBLICO" && interp.tesouro) {
    r.fontes.push("gold.dim_titulo_publico", "gold.fato_titulo_preco");
    let titulo: LinhaTitulo | null = null;
    if (interp.anoInformado) titulo = await buscarTitulo(interp.tesouro.tipo, interp.anoInformado);
    if (!titulo) {
      const disponiveis = await titulosEmNegociacao(interp.tesouro.tipo);
      if (!interp.anoInformado && disponiveis.length === 1) {
        titulo = disponiveis[0];
      } else if (disponiveis.length) {
        r.avisos.push(`${interp.tesouro.tipo} à venda hoje: ${disponiveis.map(anoDoNome).join(", ")}.`);
      }
    }
    if (titulo) {
      r.dados.titulo = paraTitulo(titulo);
      r.linhas.titulo = titulo;
      r.ativo = { tipo: "TITULO_PUBLICO", id: titulo.id_titulo, nome: titulo.nome_exibicao };
      r.rentabilidades = await rentabilidades("TITULO_PUBLICO", titulo.id_titulo);
      r.fontes.push("gold.rentabilidade_janela");
    }
  }

  // Renda fixa bancária: emissor pelo apelido ou nome (segmento prudencial do IF.data)
  if (classe === "RF_BANCARIA") {
    r.fontes.push("gold.emissor_apelido", "gold.dim_instituicao_financeira");
    const inst = await buscarInstituicao(interp.nomesCandidatos);
    if (inst?.aproximado) r.avisos.push(`Não achei o emissor "${nomeDigitado}" exatamente; entendi como ${inst.nome}.`);
    r.linhas.instituicao = inst;
    r.dados.emissor = inst ? { cnpjBase: inst.cnpj_base, nome: inst.nome, segmentoPrudencial: inst.segmento_prudencial } : null;
  }

  // Crédito privado: empresa emissora pelo nome (valor de mercado)
  if (classe === "CREDITO_PRIVADO" && interp.nomesCandidatos.length) {
    r.fontes.push("gold.dim_acao");
    const empresa = await buscarEmpresa(interp.nomesCandidatos[0]);
    if (empresa && !empresa.exato) r.avisos.push(`Não achei a empresa "${nomeDigitado}" exatamente; entendi como ${empresa.empresa}.`);
    r.linhas.empresa = empresa;
    r.dados.empresaEmissora = empresa ? { nome: empresa.empresa, valorMercado: empresa.valor_mercado } : null;
  }

  // Rentabilidade de FII e ação
  if (r.ativo && (r.ativo.tipo === "FII" || r.ativo.tipo === "ACAO")) {
    r.rentabilidades = await rentabilidades(r.ativo.tipo, r.ativo.id);
    r.fontes.push("gold.rentabilidade_janela");
  }

  r.fontes = [...new Set(["config.regras", "config.parametros", "config.objetivos", ...r.fontes])];
  return r;
}
