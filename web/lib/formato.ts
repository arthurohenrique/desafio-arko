/** Formatação em pt-BR usada pelas telas (servidor e navegador). */

const pct1 = new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 });
const pctSinal = new Intl.NumberFormat("pt-BR", { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: "exceptZero" });
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const inteiro = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const reais = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const bytes = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

/** 0,123 → "12,3%". */
export const percentual = (fracao: number) => pct1.format(fracao);
/** 0,123 → "+12,3%". */
export const percentualComSinal = (fracao: number) => pctSinal.format(fracao);
export const formatarNumero = (valor: number) => numero.format(valor);
export const formatarInteiro = (valor: number) => inteiro.format(valor);
export const formatarReais = (valor: number) => reais.format(valor);

/** "2024-03-31" → "mar/24". */
export function mesCurto(iso: string): string {
  const [ano, mes] = iso.split("-");
  return `${MESES[Number(mes) - 1]}/${ano.slice(2)}`;
}

/** "2024-03-31" → "março de 2024" (para leitores de tela e tooltips). */
export function mesLongo(iso: string): string {
  const [ano, mes] = iso.split("-").map(Number);
  return new Intl.DateTimeFormat("pt-BR", { month: "long", year: "numeric", timeZone: "UTC" }).format(Date.UTC(ano, mes - 1, 1));
}

/** "2024-03-31" ou "2024-03-31T10:00:00Z" → "31/03/2024". */
export function dataCurta(iso: string | null | undefined): string {
  if (!iso) return "—";
  return iso.slice(0, 10).split("-").reverse().join("/");
}

/**
 * Data e hora no fuso de São Paulo: "06/12/2026 14:32". Aceita ISO com fuso ou o texto do Spark
 * ("2026-12-06 17:32:00.123"), que está em UTC (fuso padrão da sessão SQL).
 */
export function dataHora(iso: string): string {
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(iso) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(iso)) iso = `${iso.replace(" ", "T")}Z`;
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function tamanhoArquivo(n: number): string {
  if (n < 1024) return `${n} B`;
  const unidades = ["KB", "MB", "GB"];
  let valor = n / 1024;
  let i = 0;
  while (valor >= 1024 && i < unidades.length - 1) {
    valor /= 1024;
    i++;
  }
  return `${bytes.format(valor)} ${unidades[i]}`;
}
