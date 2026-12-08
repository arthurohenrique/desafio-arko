/**
 * Exemplos para a tela inicial tirados da própria base: títulos do Tesouro à venda, FIIs e ações
 * com cotação e fundos abertos com prazo de resgate. As classes são intercaladas (o 1º de cada,
 * depois o 2º de cada...) para a lista ficar variada, e cada classe vem na ordem de relevância
 * (patrimônio, valor de mercado, vencimento). Paginado para a rolagem infinita.
 */

import "server-only";

import { logoDoAtivo, logoPorNome, type Logo } from "@/lib/logos";

import { consultar, tabela } from "./databricks";

export type ClasseExemplo = "TITULO_PUBLICO" | "FII" | "ACAO" | "FUNDO";

export interface ExemploDaBase {
  /** O que vai para a busca ao tocar no card. */
  texto: string;
  /** Título do card (o nome, quando o texto é um ticker ou CNPJ). */
  titulo: string;
  classe: ClasseExemplo;
  descricao: string;
  logo: Logo | null;
}

interface Linha {
  classe: ClasseExemplo;
  texto: string;
  titulo: string;
  nome: string | null;
  info: string | null;
  vencimento: string | null;
  taxa: number | null;
  dy: number | null;
  pl: number | null;
  dias: number | null;
  /** Gestora (FIIs e fundos) ou empresa (ações): só para achar o logo. */
  marca1: string | null;
  marca2: string | null;
}

export const TAMANHO_PAGINA = 12;
const MAXIMO_PAGINAS = 40;
const VALIDADE_MS = 10 * 60_000;

const pct = new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 });
const numero = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });
const reaisCompacto = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", notation: "compact", maximumFractionDigits: 1 });
const data = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

function descrever(l: Linha): string {
  const partes: (string | null)[] = [];
  if (l.classe === "TITULO_PUBLICO") {
    partes.push(l.vencimento ? `Vence em ${data(l.vencimento)}` : null);
    const indice = l.info === "IPCA" ? "IPCA + " : l.info === "SELIC" ? "Selic + " : "";
    partes.push(l.taxa !== null ? `taxa de compra ${indice}${numero.format(l.taxa)}% a.a.` : null);
  } else if (l.classe === "FII") {
    partes.push(l.nome, l.info, l.dy !== null ? `DY 12 meses ${pct.format(l.dy)}` : null);
  } else if (l.classe === "ACAO") {
    partes.push(l.nome, l.info);
  } else {
    partes.push(l.info, l.dias !== null ? `resgate D+${l.dias}` : null, l.pl !== null ? `patrimônio ${reaisCompacto.format(l.pl)}` : null);
  }
  return partes.filter(Boolean).join(" · ");
}

/** Ações e FIIs pelo ticker e, sem ícone próprio, pela gestora; fundos pela gestora; títulos pelo Tesouro. */
function logoDe(l: Linha): Logo | null {
  if (l.classe === "ACAO" || l.classe === "FII") return logoDoAtivo({ ticker: l.texto, nomes: [l.marca1, l.nome] });
  if (l.classe === "FUNDO") return logoPorNome(l.marca1, l.titulo);
  return logoPorNome(l.texto);
}

const cache = new Map<number, { itens: ExemploDaBase[]; temMais: boolean; expiraEm: number }>();

/** Uma página de exemplos; `proxima` é nula quando a base acabou. */
export async function exemplosDaBase(pagina: number): Promise<{ itens: ExemploDaBase[]; proxima: number | null }> {
  if (!Number.isInteger(pagina) || pagina < 0 || pagina >= MAXIMO_PAGINAS) return { itens: [], proxima: null };

  let guardado = cache.get(pagina);
  if (!guardado || guardado.expiraEm <= Date.now()) {
    // Inteiros já validados: LIMIT e OFFSET não aceitam marcador de parâmetro em todas as versões.
    const offset = pagina * TAMANHO_PAGINA;
    const linhas = await consultar<Linha>(
      `WITH preco_titulo AS (
         SELECT id_titulo, max_by(taxa_compra, data) AS taxa
           FROM ${tabela("gold", "fato_titulo_preco")}
          GROUP BY id_titulo
       ),
       titulos AS (
         SELECT 'TITULO_PUBLICO' AS classe, 0 AS ordem_classe, d.nome_exibicao AS texto, d.nome_exibicao AS titulo,
                CAST(NULL AS STRING) AS nome, d.indexador AS info, CAST(d.data_vencimento AS STRING) AS vencimento,
                CAST(p.taxa AS DOUBLE) AS taxa, CAST(NULL AS DOUBLE) AS dy, CAST(NULL AS DOUBLE) AS pl, CAST(NULL AS INT) AS dias,
                CAST(NULL AS STRING) AS marca1, CAST(NULL AS STRING) AS marca2,
                row_number() OVER (ORDER BY d.data_vencimento) AS rn
           FROM ${tabela("gold", "dim_titulo_publico")} d
           LEFT JOIN preco_titulo p ON p.id_titulo = d.id_titulo
          WHERE d.em_negociacao
       ),
       fiis AS (
         SELECT 'FII', 1, f.ticker, f.ticker, f.nome, f.tipo_descricao, NULL, NULL, CAST(y.dy_12m AS DOUBLE), CAST(f.patrimonio_liquido AS DOUBLE), NULL,
                f.gestor_nome, NULL,
                row_number() OVER (ORDER BY f.patrimonio_liquido DESC NULLS LAST, f.ticker)
           FROM ${tabela("gold", "dim_fii")} f
           JOIN ${tabela("gold", "dy_12m")} y ON y.ticker = f.ticker
       ),
       acoes AS (
         SELECT 'ACAO', 2, ticker, ticker, empresa, setor, NULL, NULL, NULL, CAST(valor_mercado AS DOUBLE), NULL,
                empresa, NULL,
                row_number() OVER (ORDER BY valor_mercado DESC NULLS LAST, ticker)
           FROM ${tabela("gold", "dim_acao")}
          WHERE preco IS NOT NULL
       ),
       fundos AS (
         SELECT 'FUNDO', 3,
                regexp_replace(cnpj, '^(\\\\d{2})(\\\\d{3})(\\\\d{3})(\\\\d{4})(\\\\d{2})$', '$1.$2.$3/$4-$5'),
                nome, NULL, coalesce(classificacao_anbima, classificacao, tipo_fundo), NULL, NULL, NULL,
                CAST(patrimonio_liquido AS DOUBLE), CAST(dias_resgate AS INT),
                gestor_nome, NULL,
                row_number() OVER (ORDER BY patrimonio_liquido DESC NULLS LAST, cnpj)
           FROM ${tabela("gold", "dim_fundo")}
          WHERE NOT coalesce(exclusivo, false) AND dias_resgate IS NOT NULL AND patrimonio_liquido IS NOT NULL
       )
       SELECT classe, texto, titulo, nome, info, vencimento, taxa, dy, pl, dias, marca1, marca2
         FROM (SELECT * FROM titulos UNION ALL SELECT * FROM fiis UNION ALL SELECT * FROM acoes UNION ALL SELECT * FROM fundos)
        ORDER BY rn, ordem_classe
        LIMIT ${TAMANHO_PAGINA + 1} OFFSET ${offset}`,
    );
    // Uma linha a mais só para saber se existe a próxima página.
    guardado = {
      itens: linhas.slice(0, TAMANHO_PAGINA).map((l) => ({ texto: l.texto, titulo: l.titulo, classe: l.classe, descricao: descrever(l), logo: logoDe(l) })),
      temMais: linhas.length > TAMANHO_PAGINA,
      expiraEm: Date.now() + VALIDADE_MS,
    };
    cache.set(pagina, guardado);
  }

  return { itens: guardado.itens, proxima: guardado.temMais && pagina + 1 < MAXIMO_PAGINAS ? pagina + 1 : null };
}
