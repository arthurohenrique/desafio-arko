/**
 * Monta as características do ativo (as variáveis que as regras leem) a partir do que o parser
 * entendeu do texto e dos dados que a busca encontrou no Databricks.
 *
 * Os nomes das chaves são os usados em `config.regras` (ex.: `emissor.segmento`, `fii.n_ufs`).
 */

import { formatarNumero, formatarPercentual } from "./formatacao";
import type { Classe, DadosResolvidos, Interpretacao, Parametros } from "./tipos";

interface FaixaIr {
  ate_dias: number | null;
  aliquota: number;
}

const DIA_MS = 24 * 60 * 60 * 1000;

/** Alíquota de IR da renda fixa pelo prazo em dias (tabela regressiva de `config.parametros`). */
export function aliquotaIr(dias: number | null, parametros: Parametros): number {
  const faixas = (parametros.aliquotas_ir as FaixaIr[] | undefined) ?? [];
  if (!faixas.length) throw new Error("Parâmetro aliquotas_ir ausente");
  if (dias === null) return faixas[faixas.length - 1].aliquota;
  const faixa = faixas.find((f) => f.ate_dias === null || dias <= f.ate_dias);
  return (faixa ?? faixas[faixas.length - 1]).aliquota;
}

/**
 * Equivalente bruto de uma taxa isenta: o % do CDI que um título tributado precisaria pagar para
 * render o mesmo líquido. Ex.: LCI de 90% do CDI por mais de 2 anos (IR de 15%) = 90 / 0,85 = 105,9%.
 */
export function equivalenteBruto(pctCdi: number, aliquota: number): number {
  return Math.round((pctCdi / (1 - aliquota)) * 100) / 100;
}

function diasEntre(inicio: string, fim: string): number {
  return Math.round((Date.parse(`${fim}T00:00:00Z`) - Date.parse(`${inicio}T00:00:00Z`)) / DIA_MS);
}

/** Maior janela com % do CDI disponível (36, depois 24, depois 12 meses). */
function pctCdiReferencia(porJanela: Record<number, number>): { pct: number | null; janela: number | null } {
  for (const janela of [36, 24, 12]) {
    if (typeof porJanela[janela] === "number") return { pct: porJanela[janela], janela };
  }
  return { pct: null, janela: null };
}

export interface CaracteristicasMontadas {
  classe: Classe | null;
  caracteristicas: Record<string, unknown>;
  avisos: string[];
}

export function montarCaracteristicas(
  interp: Interpretacao,
  dados: DadosResolvidos,
  parametros: Parametros,
  hoje: string,
): CaracteristicasMontadas {
  const avisos: string[] = [];
  const classe: Classe | null = dados.fii
    ? "FII"
    : dados.acao
      ? "ACAO"
      : dados.fundo
        ? "FUNDO"
        : dados.titulo
          ? "TITULO_PUBLICO"
          : interp.classe;

  const c: Record<string, unknown> = {
    classe,
    produto: interp.produto,
    rende_facil: interp.rendeFacil,
    indexador: dados.titulo?.indexador ?? interp.indexador,
    liquidez_dias: interp.liquidezDias,
    isento_ir: interp.isentoIr,
  };

  // Vencimento e prazo: a data real do Tesouro tem preferência sobre o ano digitado.
  const vencimento = dados.titulo?.dataVencimento ?? interp.vencimento;
  if (vencimento) {
    const dias = diasEntre(hoje, vencimento);
    c.vencimento = vencimento;
    c.ano_vencimento = Number(vencimento.slice(0, 4));
    c.prazo_dias = dias;
    c.prazo_anos = Math.round((dias / 365.25) * 100) / 100;
    if (dias < 0) avisos.push(`O vencimento informado (${vencimento}) já passou.`);
    if (interp.vencimentoAproximado && !dados.titulo) {
      avisos.push(`Só o ano de vencimento foi informado; considerei ${vencimento.slice(0, 4)} no meio do ano.`);
    }
  }

  // Taxa e equivalente bruto
  if (interp.pctCdi !== null || interp.spread !== null || interp.taxaPre !== null) {
    const taxa: Record<string, unknown> = { pct_cdi: interp.pctCdi, spread: interp.spread, taxa_pre: interp.taxaPre };
    if (interp.pctCdi !== null) {
      if (interp.isentoIr) {
        const prazoDias = typeof c.prazo_dias === "number" ? c.prazo_dias : null;
        const aliquota = aliquotaIr(prazoDias, parametros);
        taxa.equivalente_bruto_pct_cdi = equivalenteBruto(interp.pctCdi, aliquota);
        taxa.aliquota_ir_referencia = aliquota;
        if (prazoDias === null) {
          avisos.push(
            `Sem vencimento informado, o equivalente bruto usa a alíquota de IR de longo prazo (${formatarPercentual(aliquota)}).`,
          );
        }
      } else {
        taxa.equivalente_bruto_pct_cdi = interp.pctCdi;
      }
    }
    c.taxa = taxa;
  }

  // Emissor bancário (FGC, reserva)
  if (classe === "RF_BANCARIA") {
    if (dados.emissor) {
      c.emissor = { nome: dados.emissor.nome, segmento: dados.emissor.segmentoPrudencial, encontrado: true };
    } else {
      c.emissor = { nome: interp.nomesCandidatos[0] ?? null, segmento: null, encontrado: false };
      avisos.push(
        interp.nomesCandidatos.length
          ? `Não encontrei o emissor "${interp.nomesCandidatos[0]}" entre as instituições do Banco Central (IF.data).`
          : "O emissor não foi informado.",
      );
    }
  }

  // Emissor de crédito privado (empresa gigante)
  if (classe === "CREDITO_PRIVADO") {
    c.emissor_empresa = dados.empresaEmissora
      ? { nome: dados.empresaEmissora.nome, valor_mercado: dados.empresaEmissora.valorMercado }
      : { nome: interp.nomesCandidatos[0] ?? null, valor_mercado: null };
    if (!dados.empresaEmissora) {
      avisos.push("Não encontrei a empresa emissora entre as companhias abertas com cotação.");
    }
  }

  // Título público
  if (classe === "TITULO_PUBLICO") {
    if (dados.titulo) {
      c.titulo = {
        nome: dados.titulo.nomeExibicao,
        tipo: dados.titulo.tipoTitulo,
        categoria: dados.titulo.categoria,
        juros_semestrais: dados.titulo.jurosSemestrais,
        em_negociacao: dados.titulo.emNegociacao,
        taxa_compra: dados.titulo.taxaCompra,
      };
      if (!dados.titulo.emNegociacao) avisos.push(`${dados.titulo.nomeExibicao} não está mais à venda no Tesouro Direto.`);
    } else if (interp.anoInformado) {
      avisos.push("Não encontrei esse título na base do Tesouro Direto; a análise usa as características digitadas.");
    }
  }

  // Fundo
  if (dados.fundo) {
    const f = dados.fundo;
    const { pct, janela } = pctCdiReferencia(f.pctCdiPorJanela);
    c.fundo = {
      nome: f.nome,
      tipo: f.tipoFundo,
      classificacao: f.classificacao,
      classificacao_anbima: f.classificacaoAnbima,
      referenciado_di: f.referenciadoDi,
      dias_resgate: f.diasResgate,
      anos_historico: f.anosHistorico,
      administrador_segmento: f.administradorSegmento,
      pct_cdi: pct,
      janela_pct_cdi_meses: janela,
    };
    c.fundo_de_fundos = f.fundoDeFundos;
    if (f.diasResgate === null) avisos.push("O fundo não informou o prazo de resgate à CVM.");
  } else if (classe === "FUNDO") {
    avisos.push(
      interp.nomesCandidatos.length
        ? `Não encontrei o fundo "${interp.nomesCandidatos[0]}" no cadastro da CVM.`
        : "O nome ou o CNPJ do fundo não foi informado.",
    );
  }

  // FII
  if (dados.fii) {
    const f = dados.fii;
    c.fii = {
      nome: f.nome,
      tipo: f.tipo,
      tipo_descricao: f.tipoDescricao,
      segmento: f.segmento,
      n_imoveis: f.nImoveis,
      n_ufs: f.nUfs,
      pct_maior_inquilino: f.pctMaiorInquilino,
      pct_maior_inquilino_fmt: f.pctMaiorInquilino === null ? null : formatarPercentual(f.pctMaiorInquilino),
    };
    c.fundo_de_fundos = f.tipo === "FOF";
    c.dy_12m = f.dy12m;
    c.dy_12m_fmt = f.dy12m === null ? null : formatarPercentual(f.dy12m);
  }

  // Ação
  if (dados.acao) {
    const a = dados.acao;
    c.acao = {
      empresa: a.empresa,
      setor: a.setor,
      segmento_listagem: a.segmentoListagem,
      lucro_positivo: a.lucroPositivo,
      roe: a.roe,
      roe_fmt: a.roe === null ? null : formatarPercentual(a.roe),
      p_l: a.pL,
      p_l_fmt: a.pL === null ? null : formatarNumero(a.pL),
    };
    c.dy_12m = a.dy12m;
    c.dy_12m_fmt = a.dy12m === null ? null : formatarPercentual(a.dy12m);
  }

  // Renda fixa sem vencimento nem liquidez: não dá para encaixar num objetivo (reserva, data, varal).
  const rendaFixa = classe === "RF_BANCARIA" || classe === "TITULO_PUBLICO" || classe === "CREDITO_PRIVADO";
  if (rendaFixa && !vencimento && interp.liquidezDias === null) {
    avisos.push("Informe o vencimento (ex.: 2029) ou a liquidez (ex.: liquidez diária) para encaixar o título num objetivo.");
  }

  if (!classe) {
    avisos.push(
      interp.ticker
        ? `Não encontrei dados de ${interp.ticker} na base (FIIs e ações listados com cotação).`
        : "Não consegui identificar o tipo do ativo pelo texto digitado.",
    );
  }

  return { classe, caracteristicas: c, avisos };
}
