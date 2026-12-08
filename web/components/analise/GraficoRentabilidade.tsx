"use client";

/**
 * Retorno acumulado do ativo contra o benchmark em 12, 24 ou 36 meses (enunciado, seção 2.1).
 *
 * Feito para quem não lê gráfico financeiro todo dia:
 * - uma frase no topo diz o resultado em português ("rendeu 8,4%, mais que o CDI");
 * - os números também aparecem em reais: quanto R$ 1.000 aplicados no início viraram;
 * - uma linha explica o que é o índice de comparação (CDI, IPCA, Ibovespa, IFIX);
 * - a maior queda do período mostra o risco que a linha final esconde;
 * - o toque ou o mouse num mês mostra os dois valores daquele mês, em % e em reais.
 *
 * Um eixo só: as duas séries partem de 0% no início da janela (base comum). O ativo usa a cor de
 * destaque, com uma área suave embaixo; o benchmark, cinza. Identidade nunca só pela cor: legenda
 * com nome e valor, rótulos no fim das linhas e tabela com todos os valores. Cruz de leitura com
 * o mouse, o toque ou as setas do teclado.
 */

import { TrendingDown } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { ControleSegmentado } from "@/components/ui/ControleSegmentado";
import type { Grafico } from "@/lib/dados/apresentacao";
import { mesCurto, mesLongo, percentual, percentualComSinal } from "@/lib/formato";

const JANELAS = [12, 24, 36] as const;
type Janela = (typeof JANELAS)[number];

const ALTURA = 260;
const MARGEM = { topo: 12, direita: 60, base: 28, esquerda: 52 };
const PASSOS = [0.005, 0.01, 0.02, 0.025, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5];

/** Valor de exemplo para traduzir o retorno em dinheiro. */
const APLICADO = 1000;
const reaisInteiros = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
const emReais = (retorno: number) => reaisInteiros.format(APLICADO * (1 + retorno));
/** 0,025 → "2,5 pontos percentuais" (singular abaixo de 2, como se fala). */
function pontosPercentuais(diferenca: number) {
  const pp = Math.abs(diferenca * 100);
  return `${pp.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} ${pp >= 2 ? "pontos percentuais" : "ponto percentual"}`;
}

/** O que é cada índice de comparação, em uma frase, e como chamá-lo numa frase. */
const INDICES: { prefixo: string; nome: string; explicacao: string }[] = [
  { prefixo: "CDI", nome: "o CDI", explicacao: "taxa de referência da renda fixa; é quanto rende uma aplicação conservadora, como um CDB de 100% do CDI." },
  { prefixo: "IPCA", nome: "a inflação (IPCA)", explicacao: "a inflação oficial do Brasil; render acima dela é ganhar poder de compra." },
  { prefixo: "Ibovespa", nome: "o Ibovespa", explicacao: "a média das principais ações da bolsa brasileira." },
  { prefixo: "IFIX", nome: "o IFIX", explicacao: "a média dos fundos imobiliários da bolsa (aqui medido pelo XFIX11, fundo que replica o índice)." },
];

interface Ponto {
  mes: string;
  ativo: number;
  benchmark: number | null;
}

/** Recorta a janela e converte em retorno acumulado desde o primeiro mês dela. */
function acumulado(pontos: Grafico["pontos"], janela: number | null): Ponto[] {
  const serie = janela ? pontos.slice(-(janela + 1)) : pontos;
  const base = serie[0];
  return serie.map((p) => ({
    mes: p.mes,
    ativo: p.ativo / base.ativo - 1,
    benchmark: p.benchmark !== null && base.benchmark ? p.benchmark / base.benchmark - 1 : null,
  }));
}

/** Maior queda de um pico até um vale dentro da janela (o "pior momento" para quem entrou no pico). */
function maiorQueda(pontos: Ponto[]) {
  let pico = 0;
  let pior = { queda: 0, de: 0, ate: 0 };
  pontos.forEach((p, i) => {
    if (p.ativo > pontos[pico].ativo) pico = i;
    const queda = (1 + p.ativo) / (1 + pontos[pico].ativo) - 1;
    if (queda < pior.queda) pior = { queda, de: pico, ate: i };
  });
  return pior;
}

function escalaY(valores: number[]) {
  const min = Math.min(0, ...valores);
  const max = Math.max(0, ...valores);
  const passo = PASSOS.find((p) => (max - min) / p <= 5) ?? PASSOS[PASSOS.length - 1];
  const inicio = Math.floor(min / passo) * passo;
  const fim = Math.ceil(max / passo) * passo || passo;
  const marcas: number[] = [];
  for (let v = inicio; v <= fim + passo / 2; v += passo) marcas.push(Math.round(v / passo) * passo);
  return { inicio, fim, marcas };
}

export function GraficoRentabilidade({ grafico }: { grafico: Grafico }) {
  const disponiveis = JANELAS.filter((j) => grafico.pontos.length > j);
  const [janela, setJanela] = useState<Janela | null>(disponiveis.includes(12) ? 12 : (disponiveis.at(-1) ?? null));
  const [foco, setFoco] = useState<number | null>(null);
  const [largura, setLargura] = useState(640);
  const caixa = useRef<HTMLDivElement>(null);
  const idResumo = useId();
  const idArea = useId();

  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    const observador = new ResizeObserver(([entrada]) => setLargura(Math.round(entrada.contentRect.width)));
    observador.observe(el);
    return () => observador.disconnect();
  }, []);

  const pontos = useMemo(() => acumulado(grafico.pontos, janela), [grafico.pontos, janela]);
  const temBenchmark = pontos.some((p) => p.benchmark !== null);
  const ultimo = pontos[pontos.length - 1];
  const nomeBenchmark = grafico.benchmark;
  const ehCdi = nomeBenchmark === "CDI";
  const indice = INDICES.find((i) => nomeBenchmark.startsWith(i.prefixo));
  const queda = useMemo(() => maiorQueda(pontos), [pontos]);

  const larguraPlot = Math.max(120, largura - MARGEM.esquerda - MARGEM.direita);
  const alturaPlot = ALTURA - MARGEM.topo - MARGEM.base;
  const { inicio, fim, marcas } = escalaY(pontos.flatMap((p) => (p.benchmark === null ? [p.ativo] : [p.ativo, p.benchmark])));
  const x = (i: number) => MARGEM.esquerda + (pontos.length > 1 ? (i / (pontos.length - 1)) * larguraPlot : 0);
  const y = (v: number) => MARGEM.topo + (1 - (v - inicio) / (fim - inicio)) * alturaPlot;

  const caminho = (valor: (p: Ponto) => number | null) =>
    pontos
      .map((p, i) => [i, valor(p)] as const)
      .filter(([, v]) => v !== null)
      .map(([i, v], k) => `${k ? "L" : "M"}${x(i).toFixed(1)},${y(v!).toFixed(1)}`)
      .join("");
  const linhaAtivo = caminho((p) => p.ativo);
  // Área suave entre a linha do ativo e o zero (ponto de partida): ajuda a ver ganho e perda.
  const areaAtivo = `${linhaAtivo}L${x(pontos.length - 1).toFixed(1)},${y(0).toFixed(1)}L${x(0).toFixed(1)},${y(0).toFixed(1)}Z`;

  // Rótulos do eixo X: no máximo ~6, ancorados no último mês.
  const intervalo = Math.max(1, Math.ceil((pontos.length - 1) / (largura < 480 ? 3 : 5)));
  const marcasX = pontos.map((_, i) => i).filter((i) => (pontos.length - 1 - i) % intervalo === 0);

  // O índice pode sair com atraso (o IPCA do mês é publicado no mês seguinte): a comparação usa o
  // último mês em que há os dois valores, e o texto diz "até" quando ele não é o último do gráfico.
  let iBench = -1;
  pontos.forEach((p, i) => {
    if (p.benchmark !== null) iBench = i;
  });
  const refBench = iBench >= 0 ? pontos[iBench] : null;
  const benchAtrasado = refBench !== null && iBench < pontos.length - 1;
  const ate = benchAtrasado && refBench ? ` até ${mesCurto(refBench.mes)}` : "";

  // Rótulos no fim das linhas só quando não se sobrepõem; senão a legenda e a tabela bastam.
  const yFimAtivo = y(ultimo.ativo);
  const yFimBench = refBench?.benchmark != null ? y(refBench.benchmark) : null;
  const rotulosNoFim = yFimBench === null || benchAtrasado || Math.abs(yFimAtivo - yFimBench) >= 16;

  const retornoAtivo = ultimo.ativo;
  const retornoBench = refBench?.benchmark ?? null;
  /** Retorno do ativo no mesmo mês do último valor do índice, para comparar igual com igual. */
  const ativoNaRef = refBench?.ativo ?? retornoAtivo;
  const comparacao =
    retornoBench === null
      ? null
      : ehCdi && retornoBench > 0
        ? { rotulo: `Em % do CDI${ate}`, valor: `${Math.round((ativoNaRef / retornoBench) * 100)}%` }
        : { rotulo: `Diferença para o ${nomeBenchmark.split(" ")[0]}${ate}`, valor: `${((ativoNaRef - retornoBench) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1, signDisplay: "exceptZero" })} p.p.` };

  // Frase-resumo em português simples.
  const meses = pontos.length - 1;
  const tempo = meses % 12 === 0 ? `${meses / 12} ${meses === 12 ? "ano" : "anos"}` : `${meses} meses`;
  const verbo = retornoAtivo >= 0 ? "rendeu" : "perdeu";
  const diferenca = retornoBench === null ? null : ativoNaRef - retornoBench;
  const empate = diferenca !== null && Math.abs(diferenca) < 0.0005;
  const prefixoAte = ate ? `Até ${mesCurto(refBench!.mes)}, f` : "F";
  const situacao =
    diferenca === null || !indice
      ? null
      : empate
        ? { texto: `${ate ? `Até ${mesCurto(refBench!.mes)}, e` : "E"}mpatou com ${indice.nome}`, cor: "bg-neutro-suave text-neutro" }
        : diferenca > 0
          ? { texto: `${prefixoAte}oi ${pontosPercentuais(diferenca)} melhor que ${indice.nome}`, cor: "bg-positivo-suave text-positivo" }
          : { texto: `${prefixoAte}oi ${pontosPercentuais(diferenca)} pior que ${indice.nome}`, cor: "bg-atencao-suave text-atencao" };

  function aoMover(evento: PointerEvent<SVGRectElement>) {
    const caixaSvg = evento.currentTarget.getBoundingClientRect();
    const fracao = (evento.clientX - caixaSvg.left) / caixaSvg.width;
    setFoco(Math.max(0, Math.min(pontos.length - 1, Math.round(fracao * (pontos.length - 1)))));
  }

  function teclado(evento: KeyboardEvent) {
    const passo = { ArrowRight: 1, ArrowLeft: -1, Home: -Infinity, End: Infinity }[evento.key];
    if (passo === undefined) return;
    evento.preventDefault();
    setFoco((atual) => Math.max(0, Math.min(pontos.length - 1, (atual ?? pontos.length - 1) + passo)));
  }

  const pontoFoco = foco !== null ? pontos[foco] : null;
  const leitura = pontoFoco
    ? `${mesLongo(pontoFoco.mes)}: ativo ${percentualComSinal(pontoFoco.ativo)}${pontoFoco.benchmark !== null ? `, ${nomeBenchmark} ${percentualComSinal(pontoFoco.benchmark)}` : ""}`
    : "";
  const periodo = `${mesLongo(pontos[0].mes)} a ${mesLongo(ultimo.mes)}`;

  return (
    <div className="flex flex-col gap-4 p-4">
      {disponiveis.length ? (
        <ControleSegmentado
          rotulo="Janela de rentabilidade"
          valor={janela ?? disponiveis[0]}
          aoMudar={(v) => {
            setJanela(v);
            setFoco(null);
          }}
          opcoes={JANELAS.map((j) => ({ valor: j, rotulo: `${j} meses`, desabilitada: !disponiveis.includes(j) }))}
        />
      ) : null}

      {/* O resultado em uma frase, antes dos números */}
      <div className="flex flex-col items-start gap-2">
        <p className="text-corpo text-rotulo">
          Em {tempo} ({mesCurto(pontos[0].mes)} a {mesCurto(ultimo.mes)}), este ativo{" "}
          <strong className="font-semibold">
            {verbo} {percentual(Math.abs(retornoAtivo))}
          </strong>
          {retornoBench !== null && indice ? (
            <>
              ; {ate ? `${ate.trim()} (último dado publicado)` : "no mesmo período"}, {indice.nome} {retornoBench < 0 ? "caiu" : ehCdi ? "rendeu" : "subiu"}{" "}
              <strong className="font-semibold">{percentual(Math.abs(retornoBench))}</strong>
              {ate ? `, e este ativo ${ativoNaRef >= 0 ? "tinha rendido" : "tinha perdido"} ${percentual(Math.abs(ativoNaRef))} até lá` : ""}.
            </>
          ) : (
            "."
          )}
        </p>
        {situacao ? <p className={`rounded-full px-2.5 py-0.5 text-nota font-semibold ${situacao.cor}`}>{situacao.texto}</p> : null}
      </div>

      {/* Legenda com os números da janela: identidade por traço + nome, valor em destaque, e em reais */}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3" id={idResumo}>
        <div>
          <dt className="flex items-center gap-1.5 text-nota text-rotulo-2">
            <span aria-hidden className="h-0.5 w-4 rounded-full bg-serie-ativo" />
            Este ativo
          </dt>
          <dd className="text-titulo-2 font-semibold text-rotulo">{percentualComSinal(retornoAtivo)}</dd>
          <dd className="numeros text-nota text-rotulo-2">
            {reaisInteiros.format(APLICADO)} → {emReais(retornoAtivo)}
          </dd>
        </div>
        {retornoBench !== null ? (
          <div>
            <dt className="flex items-center gap-1.5 text-nota text-rotulo-2">
              <span aria-hidden className="h-0.5 w-4 rounded-full bg-serie-benchmark" />
              {nomeBenchmark}
              {ate}
            </dt>
            <dd className="text-titulo-2 font-semibold text-rotulo">{percentualComSinal(retornoBench)}</dd>
            <dd className="numeros text-nota text-rotulo-2">
              {reaisInteiros.format(APLICADO)} → {emReais(retornoBench)}
            </dd>
          </div>
        ) : null}
        {comparacao ? (
          <div>
            <dt className="text-nota text-rotulo-2">{comparacao.rotulo}</dt>
            <dd className="text-titulo-2 font-semibold text-rotulo">{comparacao.valor}</dd>
          </div>
        ) : null}
      </dl>

      <div ref={caixa} className="relative w-full">
        <div
          role="group"
          tabIndex={0}
          aria-label={`Gráfico de retorno acumulado, ${periodo}. Use as setas para ler mês a mês.`}
          aria-describedby={idResumo}
          onKeyDown={teclado}
          onFocus={() => setFoco((f) => f ?? pontos.length - 1)}
          onBlur={() => setFoco(null)}
          className="rounded-md focus-visible:outline-3"
        >
          <svg width={largura} height={ALTURA} className="block overflow-visible" aria-hidden>
            <defs>
              <linearGradient id={idArea} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--serie-ativo)" stopOpacity={0.18} />
                <stop offset="100%" stopColor="var(--serie-ativo)" stopOpacity={0.02} />
              </linearGradient>
            </defs>

            {/* Grade horizontal: linhas finas, recessivas; o zero (ponto de partida) mais forte */}
            {marcas.map((m) => (
              <g key={m}>
                <line
                  x1={MARGEM.esquerda}
                  x2={MARGEM.esquerda + larguraPlot}
                  y1={y(m)}
                  y2={y(m)}
                  className={Math.abs(m) < 1e-9 ? "stroke-rotulo-3" : "stroke-separador"}
                  strokeWidth={1}
                  strokeDasharray={Math.abs(m) < 1e-9 ? "4 3" : undefined}
                  shapeRendering="crispEdges"
                />
                <text x={MARGEM.esquerda - 8} y={y(m)} dy="0.32em" textAnchor="end" className="numeros fill-rotulo-2 text-legenda">
                  {percentualComSinal(m).replace(",0%", "%")}
                </text>
              </g>
            ))}
            {marcasX.map((i) => (
              <text key={i} x={x(i)} y={ALTURA - 8} textAnchor={i === 0 ? "start" : i === pontos.length - 1 ? "end" : "middle"} className="fill-rotulo-2 text-legenda">
                {mesCurto(pontos[i].mes)}
              </text>
            ))}

            <path d={areaAtivo} fill={`url(#${idArea})`} />
            {temBenchmark ? (
              <path d={caminho((p) => p.benchmark)} fill="none" className="stroke-serie-benchmark" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ) : null}
            <path d={linhaAtivo} fill="none" className="stroke-serie-ativo" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />

            {/* Fim das linhas: marcador com anel na cor da superfície e o valor ao lado */}
            {yFimBench !== null ? (
              <circle cx={x(iBench)} cy={yFimBench} r={4} className="fill-serie-benchmark stroke-celula" strokeWidth={2} />
            ) : null}
            <circle cx={x(pontos.length - 1)} cy={yFimAtivo} r={4.5} className="fill-serie-ativo stroke-celula" strokeWidth={2} />
            {rotulosNoFim ? (
              <>
                <text x={x(pontos.length - 1) + 8} y={yFimAtivo} dy="0.32em" className="numeros fill-rotulo text-legenda font-semibold">
                  {percentualComSinal(ultimo.ativo)}
                </text>
                {yFimBench !== null && retornoBench !== null && !benchAtrasado ? (
                  <text x={x(iBench) + 8} y={yFimBench} dy="0.32em" className="numeros fill-rotulo-2 text-legenda">
                    {percentualComSinal(retornoBench)}
                  </text>
                ) : null}
              </>
            ) : null}

            {/* Cruz de leitura */}
            {pontoFoco && foco !== null ? (
              <g>
                <line x1={x(foco)} x2={x(foco)} y1={MARGEM.topo} y2={MARGEM.topo + alturaPlot} className="stroke-rotulo-3" strokeWidth={1} shapeRendering="crispEdges" />
                {pontoFoco.benchmark !== null ? (
                  <circle cx={x(foco)} cy={y(pontoFoco.benchmark)} r={4} className="fill-serie-benchmark stroke-celula" strokeWidth={2} />
                ) : null}
                <circle cx={x(foco)} cy={y(pontoFoco.ativo)} r={4.5} className="fill-serie-ativo stroke-celula" strokeWidth={2} />
              </g>
            ) : null}

            {/* Área de captura maior que as linhas: o ponteiro só precisa achar o mês */}
            <rect
              x={MARGEM.esquerda}
              y={0}
              width={larguraPlot}
              height={ALTURA - MARGEM.base}
              fill="transparent"
              onPointerMove={aoMover}
              onPointerDown={aoMover}
              onPointerLeave={() => setFoco(null)}
              style={{ touchAction: "pan-y" }}
            />
          </svg>
        </div>

        {pontoFoco && foco !== null ? (
          <div
            aria-hidden
            className="pointer-events-none absolute top-0 z-10 min-w-44 rounded-controle border border-separador bg-celula px-3 py-2 shadow-[0_4px_16px_rgb(0_0_0/0.12)]"
            style={{
              // Fica do lado oposto à cruz, para não cobrir o mês lido.
              left: x(foco) > largura / 2 ? Math.max(0, x(foco) - 196) : Math.min(x(foco) + 12, Math.max(0, largura - 188)),
            }}
          >
            <p className="mb-1 text-legenda text-rotulo-2">
              {foco === 0 ? `Início: ${mesLongo(pontoFoco.mes)}` : `De ${mesCurto(pontos[0].mes)} até ${mesLongo(pontoFoco.mes)}`}
            </p>
            <p className="flex items-center gap-2 text-subtitulo">
              <span className="h-0.5 w-3 rounded-full bg-serie-ativo" />
              <span className="numeros font-semibold text-rotulo">{percentualComSinal(pontoFoco.ativo)}</span>
              <span className="numeros text-rotulo-2">{emReais(pontoFoco.ativo)}</span>
            </p>
            {pontoFoco.benchmark !== null ? (
              <p className="flex items-center gap-2 text-subtitulo">
                <span className="h-0.5 w-3 rounded-full bg-serie-benchmark" />
                <span className="numeros font-semibold text-rotulo">{percentualComSinal(pontoFoco.benchmark)}</span>
                <span className="numeros text-rotulo-2">{emReais(pontoFoco.benchmark)}</span>
              </p>
            ) : null}
          </div>
        ) : null}
        <p aria-live="polite" className="sr-only">
          {leitura}
        </p>
      </div>

      {/* Detalhes para ler o gráfico */}
      <ul className="flex flex-col gap-2 text-nota text-rotulo-2">
        <li>
          Os valores em reais simulam {reaisInteiros.format(APLICADO)} aplicados no início do período, sem impostos. Toque ou passe o mouse no gráfico para ver cada mês.
        </li>
        {indice ? (
          <li>
            <span className="font-semibold text-rotulo">{nomeBenchmark}:</span> {indice.explicacao}
          </li>
        ) : null}
        {queda.queda < -0.005 ? (
          <li className="flex gap-1.5">
            <TrendingDown aria-hidden className="mt-0.5 size-3.5 shrink-0 text-atencao" />
            <span>
              <span className="font-semibold text-rotulo">Maior queda no período: {percentualComSinal(queda.queda)}</span>, de {mesCurto(pontos[queda.de].mes)} a{" "}
              {mesCurto(pontos[queda.ate].mes)}. É quanto o investimento chegou a cair a partir de um pico; mostra o risco de oscilação.
            </span>
          </li>
        ) : null}
      </ul>

      <details className="group text-subtitulo">
        <summary className="flex min-h-alvo cursor-pointer items-center text-destaque">Ver valores mês a mês</summary>
        {/* Rola por conta própria: precisa de foco pelo teclado e de nome (axe, scrollable-region-focusable). */}
        <div tabIndex={0} role="region" aria-label="Valores mês a mês" className="mt-1 max-h-72 overflow-auto rounded-controle border border-separador">
          <table className="numeros w-full text-left text-subtitulo">
            <caption className="sr-only">Retorno acumulado desde {mesLongo(pontos[0].mes)}</caption>
            <thead className="sticky top-0 bg-celula-2 text-nota text-rotulo-2">
              <tr>
                <th scope="col" className="px-3 py-2 font-medium">Mês</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">Ativo</th>
                <th scope="col" className="px-3 py-2 text-right font-medium">{reaisInteiros.format(APLICADO)} viraram</th>
                {temBenchmark ? <th scope="col" className="px-3 py-2 text-right font-medium">{nomeBenchmark}</th> : null}
              </tr>
            </thead>
            <tbody>
              {pontos.map((p) => (
                <tr key={p.mes} className="border-t border-separador">
                  <th scope="row" className="px-3 py-1.5 font-normal text-rotulo">{mesCurto(p.mes)}</th>
                  <td className="px-3 py-1.5 text-right text-rotulo">{percentualComSinal(p.ativo)}</td>
                  <td className="px-3 py-1.5 text-right text-rotulo-2">{emReais(p.ativo)}</td>
                  {temBenchmark ? <td className="px-3 py-1.5 text-right text-rotulo-2">{p.benchmark === null ? "—" : percentualComSinal(p.benchmark)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
