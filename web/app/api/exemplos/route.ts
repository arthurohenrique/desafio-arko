/**
 * GET /api/exemplos?pagina=0&busca=petrob  →  { itens, proxima, exato }
 *
 * Sem busca: os exemplos da tela inicial. Com busca: os ativos cujo nome casa com o texto (os cards
 * filtrados enquanto a pessoa digita); `exato` diz se algum tem exatamente esse nome ou ticker.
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

  const url = new URL(request.url);
  const pagina = Number(url.searchParams.get("pagina") ?? "0");
  const busca = (url.searchParams.get("busca") ?? "").slice(0, 200);
  if (!Number.isInteger(pagina) || pagina < 0) {
    return Response.json({ erro: "Página inválida." }, { status: 400 });
  }
  try {
    return Response.json(await exemplosDaBase(pagina, busca), { headers: { "Cache-Control": "public, max-age=300" } });
  } catch (erro) {
    console.error("Falha ao carregar exemplos:", erro);
    const status = erro instanceof ErroDatabricks ? 503 : 500;
    return Response.json({ erro: "Não consegui carregar mais exemplos agora." }, { status });
  }
}
