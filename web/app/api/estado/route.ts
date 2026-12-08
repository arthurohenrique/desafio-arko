/**
 * GET /api/estado: diz se o SQL Warehouse do Databricks está ligado, sem ligá-lo.
 *
 * `{ estado: "RUNNING", frio: false }` com o banco quente; `frio: true` quando está parado ou
 * subindo, e a análise vai esperar. Se não der para ler o estado (token sem permissão, rede),
 * responde `frio: null` e a tela decide só pelo tempo de resposta.
 */

import { connection } from "next/server";

import { estadoWarehouse } from "@/lib/dados/databricks";
import { chaveDoCliente, limiteEstado, respostaLimite } from "@/lib/limite";

export async function GET(request: Request) {
  await connection(); // responde a cada requisição, nunca na pré-renderização
  const limite = limiteEstado.verificar(chaveDoCliente(request));
  if (!limite.permitido) return respostaLimite(limite);
  const semCache = { "Cache-Control": "no-store" };
  try {
    const estado = await estadoWarehouse();
    return Response.json({ estado, frio: estado !== "RUNNING" }, { headers: semCache });
  } catch {
    return Response.json({ estado: null, frio: null }, { headers: semCache });
  }
}
