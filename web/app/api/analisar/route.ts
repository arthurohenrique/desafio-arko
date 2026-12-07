/**
 * POST /api/analisar  { "texto": "CDB Banco Inter 110% CDI liquidez diária" }
 *
 * Responde com o veredito, o objetivo, as regras que decidiram, a tabela de fundamentos, o gráfico
 * e o dividend yield. Todos os dados vêm do Databricks na hora da consulta.
 */

import { analisarTexto } from "@/lib/dados/analisar";
import { ErroDatabricks } from "@/lib/dados/databricks";
import { chaveDoCliente, limiteAnalise, respostaLimite } from "@/lib/limite";

// O SQL Warehouse serverless pode levar alguns segundos para acordar.
export const maxDuration = 60;

const TAMANHO_MAXIMO = 200;

export async function POST(request: Request) {
  const limite = limiteAnalise.verificar(chaveDoCliente(request));
  if (!limite.permitido) return respostaLimite(limite);

  let texto: unknown;
  try {
    ({ texto } = (await request.json()) as { texto?: unknown });
  } catch {
    return Response.json({ erro: "Envie um JSON com o campo \"texto\"." }, { status: 400 });
  }
  if (typeof texto !== "string" || !texto.trim()) {
    return Response.json({ erro: "Digite um ativo para analisar." }, { status: 400 });
  }
  if (texto.length > TAMANHO_MAXIMO) {
    return Response.json({ erro: `Use até ${TAMANHO_MAXIMO} caracteres.` }, { status: 400 });
  }

  try {
    return Response.json(await analisarTexto(texto.trim()));
  } catch (erro) {
    console.error("Falha na análise:", erro);
    if (erro instanceof ErroDatabricks) {
      return Response.json(
        {
          erro: "Não consegui consultar a base de dados agora. Tente de novo em alguns segundos.",
          detalhe: erro.message,
        },
        { status: 503 },
      );
    }
    return Response.json({ erro: "Algo deu errado ao analisar este ativo. Tente de novo." }, { status: 500 });
  }
}
