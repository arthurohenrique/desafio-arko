"use client";

/**
 * Retorno acumulado do ativo contra o benchmark em 12, 24 ou 36 meses.
 *
 * Um eixo só: as duas séries partem de 0% no início da janela (base comum), então a comparação é
 * direta sem eixo duplo. O ativo usa a cor de destaque e o benchmark, cinza (ênfase no que foi
 * pesquisado). Identidade nunca só pela cor: legenda com nome e valor, rótulos no fim das linhas e
 * tabela com todos os valores. Cruz de leitura com o mouse ou com as setas do teclado.
 */

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

import { ControleSegmentado } from "@/components/ui/ControleSegmentado";
import type { Grafico } from "@/lib/dados/apresentacao";
import { mesCurto, mesLongo, percentualComSinal } from "@/lib/formato";

const JANELAS = [12, 24, 36] as const;
type Janela = (typeof JANELAS)[number];

const ALTURA = 240;
const MARGEM = { topo: 12, direita: 60, base: 28, esquerda: 52 };
const PASSOS = [0.005, 0.01, 0.02, 0.025, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5];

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

  // Rótulos do eixo X: no máximo ~6, ancorados no último mês.
  const intervalo = Math.max(1, Math.ceil((pontos.length - 1) / (largura < 480 ? 3 : 5)));
  const marcasX = pontos.map((_, i) => i).filter((i) => (pontos.length - 1 - i) % intervalo === 0);

  // Rótulos no fim das linhas só quando não se sobrepõem; senão a legenda e a tabela bastam.
  const yFimAtivo = y(ultimo.ativo);
  const yFimBench = ultimo.benchmark !== null ? y(ultimo.benchmark) : null;
  const rotulosNoFim = yFimBench === null || Math.abs(yFimAtivo - yFimBench) >= 16;

  const retornoAtivo = ultimo.ativo;
  const retornoBench = ultimo.benchmark;
  const comparacao =
    retornoBench === null
      ? null
      : ehCdi && retornoBench > 0
        ? { rotulo: "Em % do CDI", valor: `${Math.round((retornoAtivo / retornoBench) * 100)}%` }
        : { rotulo: `Diferença para o ${nomeBenchmark.split(" ")[0]}`, valor: `${((retornoAtivo - retornoBench) * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1, signDisplay: "exceptZero" })} p.p.` };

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

      {/* Legenda com os números da janela: identidade por traço + nome, valor em destaque */}
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3" id={idResumo}>
        <div>
          <dt className="flex items-center gap-1.5 text-nota text-rotulo-2">
            <span aria-hidden className="h-0.5 w-4 rounded-full bg-serie-ativo" />
            Este ativo
          </dt>
          <dd className="text-titulo-2 font-semibold text-rotulo">{percentualComSinal(retornoAtivo)}</dd>
        </div>
        {retornoBench !== null ? (
          <div>
            <dt className="flex items-center gap-1.5 text-nota text-rotulo-2">
              <span aria-hidden className="h-0.5 w-4 rounded-full bg-serie-benchmark" />
              {nomeBenchmark}
            </dt>
            <dd className="text-titulo-2 font-semibold text-rotulo">{percentualComSinal(retornoBench)}</dd>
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
            {/* Grade horizontal: linhas finas, recessivas; o zero um pouco mais forte */}
            {marcas.map((m) => (
              <g key={m}>
                <line
                  x1={MARGEM.esquerda}
                  x2={MARGEM.esquerda + larguraPlot}
                  y1={y(m)}
                  y2={y(m)}
                  className={Math.abs(m) < 1e-9 ? "stroke-rotulo-3" : "stroke-separador"}
                  strokeWidth={1}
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

            {temBenchmark ? (
              <path d={caminho((p) => p.benchmark)} fill="none" className="stroke-serie-benchmark" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ) : null}
            <path d={caminho((p) => p.ativo)} fill="none" className="stroke-serie-ativo" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

            {/* Fim das linhas: marcador com anel na cor da superfície e o valor ao lado */}
            {yFimBench !== null ? (
              <circle cx={x(pontos.length - 1)} cy={yFimBench} r={4} className="fill-serie-benchmark stroke-celula" strokeWidth={2} />
            ) : null}
            <circle cx={x(pontos.length - 1)} cy={yFimAtivo} r={4} className="fill-serie-ativo stroke-celula" strokeWidth={2} />
            {rotulosNoFim ? (
              <>
                <text x={x(pontos.length - 1) + 8} y={yFimAtivo} dy="0.32em" className="numeros fill-rotulo text-legenda font-semibold">
                  {percentualComSinal(ultimo.ativo)}
                </text>
                {yFimBench !== null && ultimo.benchmark !== null ? (
                  <text x={x(pontos.length - 1) + 8} y={yFimBench} dy="0.32em" className="numeros fill-rotulo-2 text-legenda">
                    {percentualComSinal(ultimo.benchmark)}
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
                <circle cx={x(foco)} cy={y(pontoFoco.ativo)} r={4} className="fill-serie-ativo stroke-celula" strokeWidth={2} />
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
            className="pointer-events-none absolute top-0 z-10 min-w-36 rounded-controle border border-separador bg-celula px-3 py-2 shadow-[0_4px_16px_rgb(0_0_0/0.12)]"
            style={{
              // Fica do lado oposto à cruz, para não cobrir o mês lido.
              left: x(foco) > largura / 2 ? Math.max(0, x(foco) - 168) : Math.min(x(foco) + 12, Math.max(0, largura - 160)),
            }}
          >
            <p className="mb-1 text-legenda text-rotulo-2">{mesLongo(pontoFoco.mes)}</p>
            <p className="flex items-center gap-2 text-subtitulo">
              <span className="h-0.5 w-3 rounded-full bg-serie-ativo" />
              <span className="numeros font-semibold text-rotulo">{percentualComSinal(pontoFoco.ativo)}</span>
              <span className="text-rotulo-2">ativo</span>
            </p>
            {pontoFoco.benchmark !== null ? (
              <p className="flex items-center gap-2 text-subtitulo">
                <span className="h-0.5 w-3 rounded-full bg-serie-benchmark" />
                <span className="numeros font-semibold text-rotulo">{percentualComSinal(pontoFoco.benchmark)}</span>
                <span className="text-rotulo-2">{nomeBenchmark}</span>
              </p>
            ) : null}
          </div>
        ) : null}
        <p aria-live="polite" className="sr-only">
          {leitura}
        </p>
      </div>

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
                {temBenchmark ? <th scope="col" className="px-3 py-2 text-right font-medium">{nomeBenchmark}</th> : null}
              </tr>
            </thead>
            <tbody>
              {pontos.map((p) => (
                <tr key={p.mes} className="border-t border-separador">
                  <th scope="row" className="px-3 py-1.5 font-normal text-rotulo">{mesCurto(p.mes)}</th>
                  <td className="px-3 py-1.5 text-right text-rotulo">{percentualComSinal(p.ativo)}</td>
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
