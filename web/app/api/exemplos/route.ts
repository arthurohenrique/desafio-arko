/**
 * GET /api/exemplos?pagina=0  →  { itens, proxima }
 *
 * Exemplos reais da base para a rolagem infinita da tela inicial (ver lib/dados/exemplos.ts).
 */

import { connection } from "next/server";

import { ErroDatabricks } from "@/lib/dados/databricks";
import { exemplosDaBase } from "@/lib/dados/exemplos";
import { chaveDoCliente, limiteExemplos, respostaLimite } from "@/lib/limite";

export const maxDuration = 60;

export async function GET(request: Request) {
  await connection(); // responde a cada requisição, nunca na pré-renderização
  const limite = limiteExemplos.verificar(chaveDoCliente(request));
  if (!limite.permitido) return respostaLimite(limite);

  const pagina = Number(new URL(request.url).searchParams.get("pagina") ?? "0");
  if (!Number.isInteger(pagina) || pagina < 0) {
    return Response.json({ erro: "Página inválida." }, { status: 400 });
  }
  try {
    return Response.json(await exemplosDaBase(pagina), { headers: { "Cache-Control": "public, max-age=300" } });
  } catch (erro) {
    console.error("Falha ao carregar exemplos:", erro);
    const status = erro instanceof ErroDatabricks ? 503 : 500;
    return Response.json({ erro: "Não consegui carregar mais exemplos agora." }, { status });
  }
}
