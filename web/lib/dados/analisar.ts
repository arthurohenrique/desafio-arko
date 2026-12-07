/**
 * Orquestra uma análise: lê a filosofia no Databricks, interpreta o texto, busca os dados do ativo,
 * aplica as regras e monta a resposta da tela. Registra a consulta na auditoria.
 */

import "server-only";

import { analisar, interpretar, type Analise } from "@/lib/engine";

import { dividendYield, fundamentos, grafico, type DividendYield, type Grafico, type LinhaFundamento } from "./apresentacao";
import { registrarConsulta } from "./auditoria";
import { filosofia } from "./consultas";
import { catalogo } from "./databricks";
import { resolver } from "./resolver";

export interface RespostaAnalise {
  consulta: string;
  dataReferencia: string;
  ativo: { nome: string; tipo: string; id: string } | null;
  analise: Analise;
  fundamentos: LinhaFundamento[];
  grafico: Grafico | null;
  dividendYield: DividendYield | null;
  avisos: string[];
  fontes: string[];
  duracaoMs: number;
}

/** Data de hoje em São Paulo (yyyy-mm-dd), para prazos e vencimentos. */
export function hojeEmSaoPaulo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

export async function analisarTexto(texto: string, usuarioId: string | null = null): Promise<RespostaAnalise> {
  const inicio = Date.now();
  const hoje = hojeEmSaoPaulo();
  try {
    const interp = interpretar(texto, hoje);
    const [regrasDaCasa, res] = await Promise.all([filosofia(), resolver(interp)]);
    const analise = analisar({
      interpretacao: interp,
      dados: res.dados,
      regras: regrasDaCasa.regras,
      parametros: regrasDaCasa.parametros,
      objetivos: regrasDaCasa.objetivos,
      hoje,
    });
    const resposta: RespostaAnalise = {
      consulta: texto,
      dataReferencia: hoje,
      ativo: res.ativo,
      analise,
      fundamentos: fundamentos(interp, analise, res),
      grafico: await grafico(interp, analise, res),
      dividendYield: dividendYield(res),
      avisos: [...res.avisos, ...analise.avisos],
      fontes: res.fontes.map((f) => `${catalogo()}.${f}`),
      duracaoMs: Date.now() - inicio,
    };
    await registrarConsulta({
      texto,
      classe: analise.classe,
      ativo_id: res.ativo?.id ?? null,
      ativo_nome: res.ativo?.nome ?? null,
      veredito: analise.veredito,
      objetivo: analise.objetivo?.codigo ?? null,
      regras_decisivas: analise.regras.filter((r) => r.decisiva).map((r) => r.id),
      duracao_ms: resposta.duracaoMs,
      erro: null,
      usuario_id: usuarioId,
    });
    return resposta;
  } catch (erro) {
    await registrarConsulta({
      texto,
      classe: null,
      ativo_id: null,
      ativo_nome: null,
      veredito: null,
      objetivo: null,
      regras_decisivas: [],
      duracao_ms: Date.now() - inicio,
      erro: erro instanceof Error ? erro.message.slice(0, 500) : String(erro),
      usuario_id: usuarioId,
    });
    throw erro;
  }
}
