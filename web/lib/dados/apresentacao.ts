/**
 * Monta as partes da resposta que a tela mostra além do veredito: tabela de fundamentos,
 * gráfico de rentabilidade (12/24/36 meses contra o benchmark) e dividend yield.
 */

import "server-only";

import type { Analise, Interpretacao } from "@/lib/engine";

import { benchmarkMensal, serieMensal, type LinhaRentabilidade } from "./consultas";
import type { Resolucao } from "./resolver";

export interface LinhaFundamento {
  rotulo: string;
  valor: string;
}

export interface PontoGrafico {
  mes: string;
  ativo: number;
  benchmark: number | null;
}

export interface Grafico {
  benchmark: string;
  /** Série simulada a partir da taxa digitada (renda fixa bancária, sem histórico próprio). */
  simulado: boolean;
  explicacao: string;
  pontos: PontoGrafico[];
  rentabilidades: { janelaMeses: number; ativo: number; benchmark: number | null; pctBenchmark: number | null }[];
}

export interface DividendYield {
  valor: number;
  proventos12m: number;
  pagamentos12m: number;
  preco: number;
  dataPreco: string;
}

const NOME_BENCHMARK: Record<string, string> = {
  CDI: "CDI",
  IPCA: "IPCA",
  IBOV: "Ibovespa",
  IFIX: "IFIX (proxy: XFIX11)",
};

const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 2 });
const reaisCompacto = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1 });
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const pct = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 2 });

const data = (iso: string | null | undefined) => (iso ? iso.slice(0, 10).split("-").reverse().join("/") : "—");
const ou = <T,>(valor: T | null | undefined, formatar: (v: T) => string) =>
  valor === null || valor === undefined ? "—" : formatar(valor);
const simNao = (v: boolean | null | undefined) => (v === null || v === undefined ? "—" : v ? "Sim" : "Não");

/** Tabela de fundamentos, com o que faz sentido para cada classe. */
export function fundamentos(interp: Interpretacao, analise: Analise, res: Resolucao): LinhaFundamento[] {
  const { linhas } = res;
  if (!analise.classe) return [];
  const c = analise.caracteristicas as Record<string, unknown>;
  const linhasTabela: LinhaFundamento[] = [];
  const add = (rotulo: string, valor: string) => linhasTabela.push({ rotulo, valor });

  if (linhas.fii) {
    const f = linhas.fii;
    add("Fundo", f.nome);
    add("Tipo", f.tipo_descricao);
    add("Segmento (CVM)", f.segmento ?? "—");
    add("Imóveis para renda", inteiro.format(f.n_imoveis));
    add("Estados", f.ufs?.length ? `${f.n_ufs} (${f.ufs.join(", ")})` : inteiro.format(f.n_ufs));
    add("Maior inquilino (% da receita)", ou(f.pct_maior_inquilino, (v) => pct.format(v)));
    add("Vacância média", ou(f.vacancia_media, (v) => pct.format(v)));
    add("Patrimônio líquido", ou(f.patrimonio_liquido, (v) => reaisCompacto.format(v)));
    add("Cotistas", ou(f.cotistas, (v) => inteiro.format(v)));
    add("Valor patrimonial da cota", ou(f.valor_patrimonial_cota, (v) => reais.format(v)));
    if (linhas.dy) add("Preço da cota", `${reais.format(linhas.dy.preco)} em ${data(linhas.dy.data_preco)}`);
    add("Dados de imóveis", `informe trimestral de ${data(f.data_trimestre)}`);
  } else if (linhas.acao) {
    const a = linhas.acao;
    add("Empresa", a.empresa);
    add("Espécie", a.especie);
    add("Setor", a.setor ?? "—");
    add("Segmento de listagem", a.segmento_listagem ?? "—");
    if (linhas.dy) add("Preço", `${reais.format(linhas.dy.preco)} em ${data(linhas.dy.data_preco)}`);
    add("P/L", ou(a.p_l, (v) => numero.format(v)));
    add("ROE", ou(a.roe, (v) => pct.format(v)));
    add("Lucro dos controladores", ou(a.lucro_controladores, (v) => reaisCompacto.format(v)));
    add("Lucro nos dois últimos exercícios", simNao(a.lucro_positivo));
    add("Valor de mercado", ou(a.valor_mercado, (v) => reaisCompacto.format(v)));
    add("Balanço de referência", data(a.data_balanco));
  } else if (linhas.fundo) {
    const f = linhas.fundo;
    add("Fundo", f.nome);
    add("CNPJ", f.cnpj.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5"));
    add("Tipo / classificação", [f.tipo_fundo, f.classificacao].filter(Boolean).join(" · "));
    add("Classificação Anbima", f.classificacao_anbima ?? "—");
    add("Fundo de fundos", simNao(f.fundo_de_fundos));
    add("Resgate", ou(f.dias_resgate, (v) => `D+${v}`));
    add("Histórico", ou(f.anos_historico, (v) => `${numero.format(v)} anos (desde ${data(f.data_inicio)})`));
    add("Patrimônio líquido", ou(f.patrimonio_liquido, (v) => reaisCompacto.format(v)));
    add("Cotistas", ou(f.cotistas, (v) => inteiro.format(v)));
    add("Taxa de administração", ou(f.taxa_administracao, (v) => `${numero.format(v)}% a.a.`));
    add("Aplicação mínima", ou(f.aplicacao_minima, (v) => reais.format(v)));
    add("Administrador", [f.administrador_nome, f.administrador_segmento && `segmento ${f.administrador_segmento}`].filter(Boolean).join(" · ") || "—");
    add("Gestor", f.gestor_nome ?? "—");
  } else if (linhas.titulo) {
    const t = linhas.titulo;
    add("Título", t.nome_exibicao);
    add("Indexador", t.indexador);
    add("Vencimento", data(t.data_vencimento));
    add("Juros semestrais", simNao(t.juros_semestrais));
    add("Taxa de compra", ou(t.taxa_compra, (v) => `${numero.format(v)}% a.a.${t.indexador === "IPCA" ? " + IPCA" : ""}`));
    add("Preço unitário (PU base)", ou(t.pu_base, (v) => reais.format(v)));
    add("Data do preço", data(t.data_preco));
    add("À venda no Tesouro Direto", simNao(t.em_negociacao));
  } else {
    // Renda fixa bancária, crédito privado, poupança, COE: características digitadas + emissor
    if (interp.produto) add("Produto", interp.produto);
    if (linhas.instituicao) {
      add("Emissor", linhas.instituicao.nome);
      add("Segmento prudencial (BCB)", linhas.instituicao.segmento_prudencial ?? "—");
      add("Tipo de instituição", linhas.instituicao.tipo_instituicao ?? "—");
    } else if (analise.classe === "RF_BANCARIA") {
      add("Emissor", "não encontrado no IF.data");
    }
    if (linhas.empresa) {
      add("Emissor", linhas.empresa.empresa);
      add("Valor de mercado", ou(linhas.empresa.valor_mercado, (v) => reaisCompacto.format(v)));
    }
    if (interp.indexador) add("Indexador", interp.indexador);
    if (interp.pctCdi !== null) add("Taxa", `${numero.format(interp.pctCdi)}% do CDI`);
    if (interp.spread !== null) add("Taxa", `${interp.indexador} + ${numero.format(interp.spread)}% a.a.`);
    if (interp.taxaPre !== null) add("Taxa", `${numero.format(interp.taxaPre)}% a.a.`);
    const taxa = c.taxa as { equivalente_bruto_pct_cdi?: number } | undefined;
    if (interp.isentoIr && taxa?.equivalente_bruto_pct_cdi) {
      add("Equivalente bruto", `${numero.format(taxa.equivalente_bruto_pct_cdi)}% do CDI`);
    }
    add("Liquidez", interp.liquidezDias === null ? "—" : interp.liquidezDias === 0 ? "Diária (D+0)" : `D+${interp.liquidezDias}`);
    add("Vencimento", typeof c.vencimento === "string" ? `${data(c.vencimento)}${interp.vencimentoAproximado ? " (aproximado)" : ""}` : "—");
    add("Isento de IR", simNao(interp.isentoIr));
  }
  return linhasTabela;
}

function rentabilidadesDoGold(linhas: LinhaRentabilidade[]): Grafico["rentabilidades"] {
  return linhas.map((r) => ({
    janelaMeses: r.janela_meses,
    ativo: r.rentabilidade,
    benchmark: r.rentabilidade_benchmark,
    pctBenchmark: r.pct_do_benchmark,
  }));
}

function rentabilidadesDaSerie(pontos: PontoGrafico[]): Grafico["rentabilidades"] {
  const resultado: Grafico["rentabilidades"] = [];
  const fim = pontos[pontos.length - 1];
  for (const janela of [12, 24, 36]) {
    const inicio = pontos[pontos.length - 1 - janela];
    if (!fim || !inicio) continue;
    const ativo = fim.ativo / inicio.ativo - 1;
    const benchmark = fim.benchmark !== null && inicio.benchmark ? fim.benchmark / inicio.benchmark - 1 : null;
    resultado.push({
      janelaMeses: janela,
      ativo,
      benchmark,
      pctBenchmark: benchmark && benchmark > 0 ? Math.round((ativo / benchmark) * 10000) / 100 : null,
    });
  }
  return resultado;
}

/** Gráfico do ativo com histórico na base, ou simulado para renda fixa bancária com taxa conhecida. */
export async function grafico(interp: Interpretacao, analise: Analise, res: Resolucao): Promise<Grafico | null> {
  if (res.ativo) {
    const serie = await serieMensal(res.ativo.tipo, res.ativo.id);
    if (serie.length < 2) return null;
    const benchmark = serie[0].benchmark;
    return {
      benchmark: NOME_BENCHMARK[benchmark] ?? benchmark,
      simulado: false,
      explicacao:
        res.ativo.tipo === "FII" || res.ativo.tipo === "ACAO"
          ? "Retorno total: preço com proventos reinvestidos, no fim de cada mês."
          : res.ativo.tipo === "FUNDO"
            ? "Cota do fundo no fim de cada mês (informe diário da CVM)."
            : "Preço unitário do título no fim de cada mês (Tesouro Transparente).",
      pontos: serie.map((p) => ({ mes: p.mes, ativo: p.valor_ativo, benchmark: p.valor_benchmark })),
      rentabilidades: rentabilidadesDoGold(res.rentabilidades),
    };
  }

  // Renda fixa bancária e crédito privado não têm histórico público: simula com a taxa digitada.
  if (analise.classe !== "RF_BANCARIA" && analise.classe !== "CREDITO_PRIVADO") return null;
  const cdi = await benchmarkMensal("CDI");
  if (cdi.length < 2) return null;
  let fatorMes: ((i: number) => number) | null = null;
  let descricao = "";
  if (interp.indexador === "CDI" && interp.pctCdi !== null) {
    const p = interp.pctCdi / 100;
    fatorMes = (i) => cdi[i].fator ** p;
    descricao = `${numero.format(interp.pctCdi)}% do CDI`;
  } else if (interp.indexador === "IPCA" && interp.spread !== null) {
    const ipca = new Map((await benchmarkMensal("IPCA")).map((x) => [x.mes, x.fator]));
    const s = (1 + interp.spread / 100) ** (1 / 12);
    fatorMes = (i) => (ipca.get(cdi[i].mes) ?? 1) * s;
    descricao = `IPCA + ${numero.format(interp.spread)}% a.a.`;
  } else if (interp.indexador === "PRE" && interp.taxaPre !== null) {
    const m = (1 + interp.taxaPre / 100) ** (1 / 12);
    fatorMes = () => m;
    descricao = `${numero.format(interp.taxaPre)}% a.a. prefixado`;
  }
  if (!fatorMes) return null;

  const pontos: PontoGrafico[] = [];
  let ativo = 100;
  let bench = 100;
  cdi.forEach((x, i) => {
    if (i > 0) {
      ativo *= fatorMes!(i);
      bench *= x.fator;
    }
    pontos.push({ mes: x.mes, ativo, benchmark: bench });
  });
  return {
    benchmark: "CDI",
    simulado: true,
    explicacao: `Simulação: ${descricao} aplicado ao histórico real do CDI${interp.indexador === "IPCA" ? " e do IPCA" : ""} (SGS/BCB), antes de impostos. Este produto não tem histórico público próprio.`,
    pontos,
    rentabilidades: rentabilidadesDaSerie(pontos),
  };
}

export function dividendYield(res: Resolucao): DividendYield | null {
  const dy = res.linhas.dy;
  if (!dy || !dy.pagamentos_12m) return null;
  return {
    valor: dy.dy_12m,
    proventos12m: dy.proventos_12m,
    pagamentos12m: dy.pagamentos_12m,
    preco: dy.preco,
    dataPreco: dy.data_preco,
  };
}
