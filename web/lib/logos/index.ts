/**
 * Logo de um ativo, resolvido a partir dos dados que a base já tem. Nada aqui é por ativo:
 *
 * 1. Ticker (ações e FIIs): arquivo em public/logos/ticker, baixado por scripts/logos.mjs.
 * 2. Marca pelo nome: gestora ou nome do fundo, emissor de CDB/LCI, Tesouro, empresa. As marcas
 *    e os padrões de nome estão em marcas.json (dados, não código). Uma marca usa o logo do
 *    próprio ticker na bolsa (ex.: Bradesco → BBDC4) ou um arquivo em public/logos.
 * 3. Gestora fora de marcas.json com logo descoberto pelos FIIs dela (gestoras.json, gerado pelo
 *    script): o nome normalizado casa exatamente e usa o ícone de um FII dela.
 *
 * Vale para servidor e navegador: os índices são JSON pequenos.
 */

import gestorasJson from "./gestoras.json";
import marcasJson from "./marcas.json";
import tickersJson from "./tickers.json";

export interface Logo {
  src: string;
  /** Versão para o tema escuro, quando a parte monocromática do logo sumiria. */
  srcEscuro?: string;
  /** Sem versão própria para o escuro (PNG): vira branco no tema escuro. */
  brancoNoEscuro?: boolean;
  largura: number;
  altura: number;
  /** Ícone quadrado com fundo próprio (logos por ticker), mostrado com cantos arredondados. */
  icone: boolean;
  /** Nome da marca, para o texto alternativo quando o logo não é decorativo. */
  marca?: string;
}

interface Marca {
  marca: string;
  nome: string;
  padroes: string[];
  ticker?: string;
  arquivo?: string;
  arquivoEscuro?: string;
  largura?: number;
  altura?: number;
  brancoNoEscuro?: boolean;
}

const LADO_ICONE = 56;
const COM_LOGO = new Set<string>(tickersJson as string[]);
const GESTORAS = gestorasJson as Record<string, string>;
const MARCAS = (marcasJson as Marca[]).map((m) => ({ ...m, regras: m.padroes.map((p) => new RegExp(p)) }));

/** Minúsculas, sem acento, só letras, números e espaço (como o ETL normaliza nomes). */
export function normalizar(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function logoDoTicker(ticker: string | null | undefined, marca?: string): Logo | null {
  const t = ticker?.toUpperCase();
  if (!t || !COM_LOGO.has(t)) return null;
  return { src: `/logos/ticker/${t}.svg`, largura: LADO_ICONE, altura: LADO_ICONE, icone: true, marca };
}

function logoDaMarca(m: Marca): Logo | null {
  if (m.ticker) return logoDoTicker(m.ticker, m.nome);
  if (!m.arquivo) return null;
  return {
    src: `/logos/${m.arquivo}`,
    srcEscuro: m.arquivoEscuro ? `/logos/${m.arquivoEscuro}` : undefined,
    brancoNoEscuro: m.brancoNoEscuro,
    largura: m.largura ?? 32,
    altura: m.altura ?? 32,
    icone: false,
    marca: m.nome,
  };
}

/** Primeira marca cujo padrão casa com algum dos nomes, na ordem em que os nomes vêm. */
export function logoPorNome(...nomes: (string | null | undefined)[]): Logo | null {
  for (const nome of nomes) {
    if (!nome) continue;
    const n = normalizar(nome);
    const marca = MARCAS.find((m) => m.regras.some((r) => r.test(n)));
    const logo = (marca && logoDaMarca(marca)) || (GESTORAS[n] ? logoDoTicker(GESTORAS[n]) : null);
    if (logo) return logo;
  }
  return null;
}

/** Logo do ativo: pelo ticker, se houver, e senão pelos nomes ligados a ele (do mais ao menos específico). */
export function logoDoAtivo({ ticker, nomes = [] }: { ticker?: string | null; nomes?: (string | null | undefined)[] }): Logo | null {
  return logoDoTicker(ticker) ?? logoPorNome(...nomes);
}
