/**
 * Tolerância a erro de digitação nas palavras que definem o tipo do ativo ("tesoro" → "tesouro",
 * "debentur" → "debenture", "imobilirio" → "imobiliario"). Nomes de empresas, bancos e fundos não
 * passam por aqui: a busca no Databricks já é aproximada (lib/dados/consultas.ts).
 *
 * Só corrige palavras de 5 letras ou mais, com no máximo 1 erro, e só quando existe uma única palavra
 * do vocabulário mais próxima. Toda correção é devolvida para a
 * resposta avisar ("Corrigi “tesoro” para “tesouro”").
 */

/** Palavras que o parser usa para reconhecer o tipo, o indexador, a liquidez e o vencimento. */
const VOCABULARIO = [
  "tesouro", "poupanca", "debenture", "debentures", "incentivada", "incentivadas", "imobiliario",
  "imobiliarios", "prefixado", "liquidez", "diaria", "vencimento", "multimercado", "aposentadoria",
  "semestrais", "selic", "fundo", "fundos", "imediato", "resgate", "isento", "certificado", "estruturadas",
  "operacoes", "cambio", "rende", "facil", "renda", "extra", "educa", "acoes", "juros",
];
/**
 * Palavras comuns em nomes de ativos que ficam a 1 ou 2 letras de uma palavra do vocabulário e não
 * podem ser "corrigidas" ("rendimento" não é "vencimento", "credit" não é "credito").
 */
const PROTEGIDAS = [
  "rendimento", "rendimentos", "investimento", "investimentos", "referenciado", "credito", "credit", "privado",
  "fundamento", "segmento", "imobiliaria", "logistica", "selecao", "seleta", "renova", "rendas",
];
const CONHECIDAS = new Set([...VOCABULARIO, ...PROTEGIDAS]);

/** Distância de edição contando a troca de duas letras vizinhas como um erro só. */
export function distancia(a: string, b: string): number {
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + custo);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}

export const tolerancia = (palavra: string) => (palavra.length >= 8 ? 2 : palavra.length >= 5 ? 1 : 0);

export interface Correcao {
  de: string;
  para: string;
}

/** Corrige, no texto já normalizado, as palavras do vocabulário escritas com erro. */
export function corrigirVocabulario(texto: string): { texto: string; correcoes: Correcao[] } {
  const correcoes: Correcao[] = [];
  const corrigido = texto.replace(/[a-z]+/g, (palavra) => {
    // No vocabulário, só 1 erro: com 2, palavras de nome viravam palavras de tipo ("rendimento" → "vencimento").
    const limite = Math.min(tolerancia(palavra), 1);
    if (!limite || CONHECIDAS.has(palavra)) return palavra;
    let melhor: string | null = null;
    let menor = Infinity;
    let empate = false;
    for (const candidata of VOCABULARIO) {
      if (Math.abs(candidata.length - palavra.length) > limite) continue;
      const d = distancia(palavra, candidata);
      if (d < menor) {
        menor = d;
        melhor = candidata;
        empate = false;
      } else if (d === menor) {
        empate = true;
      }
    }
    if (!melhor || menor > limite || empate) return palavra;
    correcoes.push({ de: palavra, para: melhor });
    return melhor;
  });
  return { texto: corrigido, correcoes };
}
