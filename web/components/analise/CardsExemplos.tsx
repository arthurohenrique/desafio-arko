"use client";

/**
 * Exemplos da tela inicial em cards de alturas variadas (mosaico). Tocar num card já abre a análise
 * daquele ativo.
 *
 * Primeiro vêm os exemplos do enunciado, escritos à mão. Ao chegar no fim, mais exemplos são
 * carregados da própria base (GET /api/exemplos): títulos do Tesouro, FIIs, ações e fundos reais.
 * As frases dizem o que o exemplo é, nunca o veredito: quem decide são as regras e os dados.
 *
 * O mosaico distribui os cards em colunas fixas (card n na coluna n mod colunas). Com colunas CSS,
 * cada carga nova reorganizaria tudo e os cards já vistos pulariam de lugar.
 */

import { Building2, ChartLine, Landmark, PiggyBank, ReceiptText, RefreshCw, Wallet, type LucideIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { Botao } from "@/components/ui/Botao";
import { Esqueleto } from "@/components/ui/Esqueleto";
import { LogoAtivo } from "@/components/ui/LogoAtivo";
import type { ClasseExemplo, ExemploDaBase } from "@/lib/dados/exemplos";
import { distancia, tolerancia } from "@/lib/engine/aproximacao";
import { normalizar } from "@/lib/engine/parser";
import { logoPorNome, type Logo } from "@/lib/logos";

interface Exemplo {
  /** O que vai para a busca. */
  texto: string;
  /** Título do card quando difere do texto (ex.: nome do fundo, cujo texto é o CNPJ). */
  titulo?: string;
  classe: string;
  descricao: string;
  Icone: LucideIcon;
  logo?: Logo | null;
}

// Logos dos exemplos do enunciado pelo mesmo resolvedor da análise (lib/logos/marcas.json).
export const EXEMPLOS: Exemplo[] = [
  {
    texto: "CDB Banco Itaú 100% CDI liquidez diária",
    classe: "Renda fixa bancária",
    descricao: "Banco grande com resgate no mesmo dia: o caso da reserva de emergência.",
    Icone: PiggyBank,
    logo: logoPorNome("Itaú Unibanco"),
  },
  {
    texto: "HGLG11",
    classe: "Fundo imobiliário",
    descricao: "Só o ticker. Gestão da Pátria. Mostra imóveis, estados, inquilinos, vacância e dividend yield.",
    Icone: Building2,
    logo: logoPorNome("Pátria Investimentos"),
  },
  {
    texto: "CDB Banco Pequeno S.A. 130% CDI vencimento 2028",
    classe: "Renda fixa bancária",
    descricao: "Taxa bem acima do mercado de um banco fora do grupo dos grandes.",
    Icone: PiggyBank,
  },
  {
    texto: "Tesouro IPCA+ 2045",
    classe: "Título público",
    descricao: "Atrelado à inflação, com vencimento longo.",
    Icone: Landmark,
    logo: logoPorNome("Tesouro Nacional"),
  },
  {
    texto: "LCI Banco Inter 95% CDI vencimento 2027",
    classe: "Renda fixa isenta",
    descricao: "Isenta de IR: a comparação usa o equivalente bruto em % do CDI.",
    Icone: ReceiptText,
    logo: logoPorNome("Banco Inter"),
  },
  {
    texto: "Petrobras",
    classe: "Ação",
    descricao: "Só o nome da empresa: a busca encontra o ticker.",
    Icone: ChartLine,
    logo: logoPorNome("Petrobras"),
  },
  {
    texto: "MXRF11",
    classe: "Fundo imobiliário",
    descricao: "FII de papel da XP Asset, que investe em recebíveis imobiliários.",
    Icone: Building2,
    logo: logoPorNome("XP Vista Asset Management"),
  },
];

const CLASSES: Record<ClasseExemplo, { rotulo: string; Icone: LucideIcon }> = {
  TITULO_PUBLICO: { rotulo: "Título público", Icone: Landmark },
  FII: { rotulo: "Fundo imobiliário", Icone: Building2 },
  ACAO: { rotulo: "Ação", Icone: ChartLine },
  FUNDO: { rotulo: "Fundo de investimento", Icone: Wallet },
};

function daBase(e: ExemploDaBase): Exemplo {
  const { rotulo, Icone } = CLASSES[e.classe];
  return {
    texto: e.texto,
    titulo: e.titulo !== e.texto ? e.titulo : undefined,
    classe: rotulo,
    descricao: e.descricao,
    Icone,
    logo: e.logo,
  };
}

// Número de colunas do mosaico, acompanhando a largura da tela.
const FAIXAS = [
  ["(min-width: 640px)", 3],
  ["(min-width: 420px)", 2],
] as const;
function lerColunas() {
  return FAIXAS.find(([consulta]) => window.matchMedia(consulta).matches)?.[1] ?? 1;
}
function assinarColunas(aviso: () => void) {
  const consultas = FAIXAS.map(([consulta]) => window.matchMedia(consulta));
  consultas.forEach((c) => c.addEventListener("change", aviso));
  return () => consultas.forEach((c) => c.removeEventListener("change", aviso));
}

function CardExemplo({ exemplo, aoEscolher }: { exemplo: Exemplo; aoEscolher: (texto: string) => void }) {
  const { texto, titulo, classe, descricao, Icone, logo } = exemplo;
  return (
    <button
      type="button"
      onClick={() => aoEscolher(texto)}
      className="flex w-full flex-col gap-2 rounded-grupo bg-celula p-4 text-left shadow-[0_1px_2px_rgb(0_0_0/0.04),0_0_0_0.5px_var(--separator)] transition-[box-shadow,transform] hover:-translate-y-0.5 hover:shadow-[0_6px_18px_rgb(0_0_0/0.08),0_0_0_0.5px_var(--separator)] active:translate-y-0"
    >
      {logo ? <LogoAtivo logo={logo} /> : null}
      <span className="flex items-center gap-1.5 text-nota text-rotulo-2">
        {/* Com logo próprio, o ícone genérico da classe sai: a marca já identifica o ativo. */}
        {logo ? null : <Icone aria-hidden className="size-4 text-destaque" strokeWidth={2.2} />}
        {classe}
      </span>
      <span className="line-clamp-3 text-manchete font-semibold text-rotulo">{titulo ?? texto}</span>
      {titulo ? <span className="numeros font-mono text-legenda text-rotulo-2">{texto}</span> : null}
      <span className="text-subtitulo text-rotulo-2">{descricao}</span>
    </button>
  );
}

function EsqueletoCard() {
  return (
    <div aria-hidden className="flex flex-col gap-2 rounded-grupo bg-celula p-4">
      <Esqueleto className="h-3 w-24" />
      <Esqueleto className="h-5 w-3/4" />
      <Esqueleto className="h-4 w-full" />
      <Esqueleto className="h-4 w-2/3" />
    </div>
  );
}

type Situacao = "ocioso" | "carregando" | "erro";

/**
 * O exemplo casa com o que foi digitado? Mesma tolerância da busca no servidor: cada palavra digitada
 * precisa ser começo de uma palavra do exemplo ou diferir dela por erro de digitação.
 */
function combina(exemplo: Exemplo, busca: string): boolean {
  const palavrasDoExemplo = normalizar(`${exemplo.texto} ${exemplo.titulo ?? ""} ${exemplo.classe}`).split(/[^a-z0-9]+/);
  return normalizar(busca)
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length >= 2)
    .every((p) => palavrasDoExemplo.some((w) => w.startsWith(p) || (tolerancia(p) > 0 && distancia(w, p) <= tolerancia(p))));
}

interface CardsExemplosProps {
  aoEscolher: (texto: string) => void;
  /** Texto digitado (já com a espera de digitação): filtra os cards. Vazio mostra todos os exemplos. */
  busca?: string;
}

/** Para recomeçar a lista quando a busca muda, o componente pai usa `key={busca}`. */
export function CardsExemplos({ aoEscolher, busca = "" }: CardsExemplosProps) {
  const colunas = useSyncExternalStore(assinarColunas, lerColunas, () => 3);
  const fixos = useMemo(() => (busca ? EXEMPLOS.filter((e) => combina(e, busca)) : EXEMPLOS), [busca]);
  const [extras, setExtras] = useState<Exemplo[]>([]);
  const [proxima, setProxima] = useState<number | null>(0);
  const [situacao, setSituacao] = useState<Situacao>("ocioso");
  const [anuncio, setAnuncio] = useState("");
  const emAndamento = useRef(false);
  const sentinela = useRef<HTMLDivElement>(null);

  const carregar = useCallback(async () => {
    if (emAndamento.current || proxima === null) return;
    emAndamento.current = true;
    setSituacao("carregando");
    try {
      const resposta = await fetch(`/api/exemplos?pagina=${proxima}${busca ? `&busca=${encodeURIComponent(busca)}` : ""}`);
      const corpo = (await resposta.json()) as { itens?: ExemploDaBase[]; proxima?: number | null; erro?: string };
      if (!resposta.ok || !corpo.itens) throw new Error(corpo.erro ?? `HTTP ${resposta.status}`);
      const novos = corpo.itens.map(daBase);
      setExtras((atuais) => {
        // Não repete um ativo que já está na tela (ex.: HGLG11 entre os exemplos do enunciado).
        const vistos = new Set([...fixos, ...atuais].map((e) => e.texto));
        return [...atuais, ...novos.filter((e) => !vistos.has(e.texto))];
      });
      setProxima(corpo.proxima ?? null);
      setAnuncio(busca ? `${novos.length} ativos encontrados para ${busca}.` : `${novos.length} exemplos carregados.`);
      setSituacao("ocioso");
    } catch (erro) {
      console.error(erro);
      setSituacao("erro");
    } finally {
      emAndamento.current = false;
    }
  }, [proxima, busca, fixos]);

  // Rolagem infinita: carrega quando o fim da lista chega perto da tela. Recria o observador a cada
  // página, então se o fim continuar visível (tela alta), a próxima página também vem.
  useEffect(() => {
    const alvo = sentinela.current;
    if (!alvo || proxima === null || situacao === "erro") return;
    const observador = new IntersectionObserver(([entrada]) => entrada.isIntersecting && void carregar(), { rootMargin: "0px 0px 600px 0px" });
    observador.observe(alvo);
    return () => observador.disconnect();
  }, [carregar, proxima, situacao]);

  const todos = [...fixos, ...extras];
  const porColuna = Array.from({ length: colunas }, (_, c) => todos.filter((_, i) => i % colunas === c));
  const semResultado = busca && !todos.length && proxima === null && situacao === "ocioso";

  return (
    <section aria-labelledby="titulo-exemplos">
      <h2 id="titulo-exemplos" className="mb-2 text-nota text-rotulo-2">
        {busca ? `Ativos da base para “${busca}”: toque para analisar` : "Exemplos: toque para analisar"}
      </h2>
      {semResultado ? (
        <p className="rounded-grupo bg-celula px-4 py-6 text-center text-subtitulo text-rotulo-2">
          Nenhum ativo da base com esse nome. Aperte Enter para analisar o texto como descrição do produto (ex.: CDB, LCI, debênture).
        </p>
      ) : null}
      <div className="flex items-start gap-3">
        {porColuna.map((lista, c) => (
          <ul key={c} className="flex min-w-0 flex-1 flex-col gap-3">
            {lista.map((exemplo) => (
              <li key={exemplo.texto}>
                <CardExemplo exemplo={exemplo} aoEscolher={aoEscolher} />
              </li>
            ))}
            {situacao === "carregando" ? (
              <li aria-hidden>
                <EsqueletoCard />
              </li>
            ) : null}
          </ul>
        ))}
      </div>

      {/* Fim da lista: o observador carrega sozinho; o botão serve a quem navega pelo teclado. */}
      <div ref={sentinela} className="mt-3 flex min-h-alvo flex-col items-center justify-center gap-2 text-center">
        {situacao === "erro" ? (
          <>
            <p className="text-subtitulo text-rotulo-2">Não consegui carregar mais exemplos agora.</p>
            <Botao estilo="tingido" icone={<RefreshCw aria-hidden className="size-4" />} onClick={() => void carregar()}>
              Tentar de novo
            </Botao>
          </>
        ) : proxima === null ? (
          semResultado ? null : <p className="text-nota text-rotulo-2">{busca ? "Esses são todos os ativos encontrados." : "Esses são todos os exemplos."}</p>
        ) : (
          <Botao estilo="simples" carregando={situacao === "carregando"} onClick={() => void carregar()}>
            {situacao === "carregando" ? "Carregando exemplos" : "Carregar mais exemplos"}
          </Botao>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {anuncio}
      </p>
    </section>
  );
}
