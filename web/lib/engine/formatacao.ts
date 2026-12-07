/**
 * Formatação de números e montagem das mensagens das regras.
 *
 * As mensagens de `config.regras` têm marcadores `{caminho}` (ex.: `{emissor.segmento}`,
 * `{param.ano_max_varal}`), trocados pelo valor correspondente nas características.
 */

const numeroBr = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const numeroBrSemMilhar = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2, useGrouping: false });
const percentualBr = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });

/** Separador de milhar só a partir de 10.000, para anos (2040) e prazos não virarem "2.040". */
export function formatarNumero(valor: number): string {
  return Math.abs(valor) >= 10000 ? numeroBr.format(valor) : numeroBrSemMilhar.format(valor);
}

/** Fração em percentual: 0.047 → "4,7%". */
export function formatarPercentual(fracao: number): string {
  return percentualBr.format(fracao);
}

export function formatarValor(valor: unknown): string {
  if (valor === null || valor === undefined || valor === "") return "não informado";
  if (typeof valor === "number") return formatarNumero(valor);
  if (typeof valor === "boolean") return valor ? "sim" : "não";
  if (Array.isArray(valor)) return valor.map(formatarValor).join(", ");
  return String(valor);
}

/** Lê um caminho com pontos (ex.: "fii.n_imoveis") num objeto. */
export function lerCaminho(objeto: unknown, caminho: string): unknown {
  let atual: unknown = objeto;
  for (const parte of caminho.split(".")) {
    if (atual === null || atual === undefined || typeof atual !== "object") return undefined;
    atual = (atual as Record<string, unknown>)[parte];
  }
  return atual;
}

/** Troca cada `{caminho}` da mensagem pelo valor formatado. */
export function preencherMensagem(modelo: string, dados: Record<string, unknown>): string {
  return modelo.replace(/\{([a-zA-Z0-9_.]+)\}/g, (_, caminho: string) => formatarValor(lerCaminho(dados, caminho)));
}

/**
 * Versões formatadas dos parâmetros: para cada número entre 0 e 1 (uma fração), cria
 * `<chave>_fmt` em percentual (ex.: `acao_roe_min_fmt` = "10%").
 */
export function parametrosComFormatacao(parametros: Record<string, unknown>): Record<string, unknown> {
  const resultado: Record<string, unknown> = { ...parametros };
  for (const [chave, valor] of Object.entries(parametros)) {
    if (typeof valor === "number" && valor > 0 && valor < 1) {
      resultado[`${chave}_fmt`] = formatarPercentual(valor);
    }
  }
  return resultado;
}
