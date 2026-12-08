/**
 * Limite de requisições por cliente, em janela deslizante e em memória.
 *
 * Protege o SQL Warehouse (cada análise roda de 5 a 10 consultas) de abuso e de loops no cliente.
 * Em memória quer dizer por instância do servidor: na Vercel, cada instância conta à parte. Serve
 * para o volume deste projeto; para um limite global, o mesmo contrato iria para um Redis
 * (ver docs/decisoes.md, D-022).
 */

export interface ResultadoLimite {
  permitido: boolean;
  restantes: number;
  /** Segundos até liberar a próxima requisição (0 quando permitido). */
  tentarEmSegundos: number;
}

export interface Limitador {
  verificar(chave: string, agora?: number): ResultadoLimite;
}

export function criarLimitador({ maximo, janelaMs, maxChaves = 10_000 }: { maximo: number; janelaMs: number; maxChaves?: number }): Limitador {
  const acessos = new Map<string, number[]>();

  return {
    verificar(chave, agora = Date.now()) {
      const recentes = (acessos.get(chave) ?? []).filter((t) => t > agora - janelaMs);

      if (recentes.length >= maximo) {
        acessos.set(chave, recentes);
        return { permitido: false, restantes: 0, tentarEmSegundos: Math.max(1, Math.ceil((recentes[0] + janelaMs - agora) / 1000)) };
      }

      recentes.push(agora);
      acessos.delete(chave); // reinsere no fim: o Map fica em ordem de uso
      acessos.set(chave, recentes);
      // Teto de memória: descarta os clientes usados há mais tempo.
      while (acessos.size > maxChaves) acessos.delete(acessos.keys().next().value!);

      return { permitido: true, restantes: maximo - recentes.length, tentarEmSegundos: 0 };
    },
  };
}

/** IP do cliente atrás do proxy da Vercel (primeiro endereço de x-forwarded-for). */
export function chaveDoCliente(request: Request): string {
  const encaminhado = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return encaminhado || request.headers.get("x-real-ip") || "local";
}

/** Resposta 429 com Retry-After, no mesmo formato de erro das outras respostas da API. */
export function respostaLimite(resultado: ResultadoLimite): Response {
  return Response.json(
    { erro: `Muitas análises em pouco tempo. Tente de novo em ${resultado.tentarEmSegundos} s.` },
    { status: 429, headers: { "Retry-After": String(resultado.tentarEmSegundos) } },
  );
}

const inteiroDoAmbiente = (nome: string, padrao: number) => {
  const valor = Number(process.env[nome]);
  return Number.isInteger(valor) && valor > 0 ? valor : padrao;
};

/** Limites das rotas. Ajustáveis por variável de ambiente, sem mudar código. */
export const limiteAnalise = criarLimitador({ maximo: inteiroDoAmbiente("LIMITE_ANALISES_POR_MINUTO", 20), janelaMs: 60_000 });
export const limiteWarmup = criarLimitador({ maximo: 6, janelaMs: 60_000 });
/** Estado do warehouse: uma leitura por análise, então acompanha o limite de análises com folga. */
export const limiteEstado = criarLimitador({ maximo: 60, janelaMs: 60_000 });
// Os cards filtram enquanto a pessoa digita: mais folga que a análise.
export const limiteExemplos = criarLimitador({ maximo: 120, janelaMs: 60_000 });
