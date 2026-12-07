/**
 * GET /api/warmup: acorda o SQL Warehouse serverless do Databricks e carrega as regras.
 * Chamar antes de uma demonstração evita a espera da primeira consulta (cerca de 7 s a frio).
 */

import { connection } from "next/server";

import { aquecer, filosofia } from "@/lib/dados/consultas";
import { ErroDatabricks } from "@/lib/dados/databricks";
import { chaveDoCliente, limiteWarmup, respostaLimite } from "@/lib/limite";

export const maxDuration = 60;

export async function GET(request: Request) {
  await connection(); // responde a cada requisição, nunca na pré-renderização
  const limite = limiteWarmup.verificar(chaveDoCliente(request));
  if (!limite.permitido) return respostaLimite(limite);
  const inicio = Date.now();
  try {
    const [{ ok }, regras] = await Promise.all([aquecer(), filosofia()]);
    return Response.json({ ok, regras: regras.regras.length, duracaoMs: Date.now() - inicio });
  } catch (erro) {
    const mensagem = erro instanceof ErroDatabricks ? erro.message : "Falha ao acordar o Databricks.";
    return Response.json({ ok: false, erro: mensagem, duracaoMs: Date.now() - inicio }, { status: 503 });
  }
}
