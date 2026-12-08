"use client";

/**
 * Tela de espera da análise. A primeira consulta do dia liga o SQL Warehouse do Databricks e pode
 * levar vários segundos; em vez de só blocos pulsando, mostra as etapas do que o servidor faz
 * (HIG, Loading: dizer o que está acontecendo e não deixar a tela parada).
 *
 * As etapas avançam pelo tempo decorrido, não por eventos do servidor (a API responde de uma vez).
 * A última fica "em andamento" até a resposta chegar. Quando ela chega (`pronto`), as etapas que
 * faltam ganham o check uma a uma, em ritmo curto, e só então o resultado entra (`aoConcluir`).
 *
 * A espera completa só aparece quando vai haver espera: o banco está frio (`/api/estado` diz que
 * o SQL Warehouse não está ligado) ou a resposta está demorando além do normal (cobre o que o
 * estado não mostra, como a função da Vercel ligando a frio ou um estado que não deu para ler). Com o banco
 * quente, mostra só um indicador discreto, que nem chega a aparecer se a resposta vier logo, e o
 * resultado entra direto, com o fade de entrada.
 */

import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { EsqueletoSecao } from "@/components/ui/Esqueleto";

const ETAPAS = [
  { texto: "Pesquisando no Databricks", aPartirDe: 0 },
  { texto: "Analisando o ativo pelas regras da filosofia", aPartirDe: 3000 },
  { texto: "Montando fundamentos e gráfico", aPartirDe: 5500 },
] as const;

/**
 * Sem resposta depois deste tempo, a espera completa aparece mesmo sem o banco estar frio. Com o
 * banco confirmado quente, a consulta leva de 1 a 3 s, então espera mais; sem saber o estado, menos.
 */
const LIMIAR_QUENTE_MS = 3000;
const LIMIAR_DESCONHECIDO_MS = 1000;
/** Depois disso, explica por que está demorando. */
const AVISO_DEMORA_MS = 4000;
/** Com a resposta pronta: intervalo entre um check e o próximo, e pausa com tudo marcado. */
const PASSO_FINAL_MS = 280;
const PAUSA_FINAL_MS = 400;

function Girando({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`inline-block shrink-0 animate-spin rounded-full border-2 border-destaque/25 border-t-destaque ${className}`}
    />
  );
}

interface Props {
  consulta: string;
  /** A resposta já chegou: fecha as etapas que faltam e depois chama `aoConcluir`. */
  pronto?: boolean;
  aoConcluir?: () => void;
}

export function CarregandoAnalise({ consulta, pronto = false, aoConcluir }: Props) {
  const [decorrido, setDecorrido] = useState(0);
  const [fechadas, setFechadas] = useState(0);
  /** Banco frio? `null` enquanto não se sabe ou quando não deu para ler o estado. */
  const [frio, setFrio] = useState<boolean | null>(null);
  const concluir = useRef(aoConcluir);
  useEffect(() => {
    concluir.current = aoConcluir;
  });

  const pelaHora = ETAPAS.reduce((ultima, etapa, i) => (decorrido >= etapa.aPartirDe ? i : ultima), 0);
  /** Índice da etapa em andamento; `ETAPAS.length` quando todas já têm check. */
  const atual = pronto ? Math.min(pelaHora + fechadas, ETAPAS.length) : pelaHora;
  const tudoFeito = atual >= ETAPAS.length;
  const demorando = decorrido >= AVISO_DEMORA_MS && !pronto;
  const completo = frio === true || decorrido >= (frio === false ? LIMIAR_QUENTE_MS : LIMIAR_DESCONHECIDO_MS);

  // Pergunta ao servidor se o warehouse está ligado (não o liga; a análise já está a caminho).
  useEffect(() => {
    const controle = new AbortController();
    fetch("/api/estado", { signal: controle.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((corpo: { frio?: boolean | null } | null) => setFrio(corpo?.frio ?? null))
      .catch(() => undefined);
    return () => controle.abort();
  }, []);

  // Banco quente e resposta rápida: nada de etapas, o resultado entra direto.
  useEffect(() => {
    if (pronto && !completo) concluir.current?.();
  }, [pronto, completo]);

  // Relógio das etapas enquanto espera a resposta.
  useEffect(() => {
    if (pronto) return;
    const inicio = performance.now();
    const id = window.setInterval(() => setDecorrido(performance.now() - inicio), 250);
    return () => window.clearInterval(id);
  }, [pronto]);

  // Resposta pronta com a espera completa na tela: um check por vez nas etapas que faltam.
  useEffect(() => {
    if (!pronto || !completo || tudoFeito) return;
    const id = window.setTimeout(() => setFechadas((n) => n + 1), PASSO_FINAL_MS);
    return () => window.clearTimeout(id);
  }, [pronto, completo, tudoFeito, fechadas]);

  // Tudo marcado: uma pausa curta para a pessoa ver, e entra o resultado.
  useEffect(() => {
    if (!tudoFeito || !completo) return;
    const id = window.setTimeout(() => concluir.current?.(), PAUSA_FINAL_MS);
    return () => window.clearTimeout(id);
  }, [tudoFeito, completo]);

  if (!completo) {
    // Indicador discreto: surge com um pequeno atraso, então uma resposta rápida não o mostra.
    return (
      <div role="status" className="flex animate-surgir-atrasado items-center gap-3 px-1 py-2 text-corpo text-rotulo-2">
        <Girando className="size-4" />
        <span className="min-w-0 truncate">Analisando “{consulta}”…</span>
      </div>
    );
  }

  return (
    <div className="flex animate-surgir flex-col gap-8">
      <section aria-labelledby="titulo-carregando" className="rounded-grupo bg-celula p-5">
        <div className="flex items-center gap-3">
          {tudoFeito ? (
            <span aria-hidden className="flex size-5 shrink-0 animate-surgir items-center justify-center rounded-full bg-positivo">
              <Check className="size-3.5 text-white" strokeWidth={3} />
            </span>
          ) : (
            <Girando className="size-5" />
          )}
          <h2 id="titulo-carregando" className="min-w-0 truncate text-manchete font-semibold text-rotulo">
            {tudoFeito ? "Análise pronta" : `Analisando “${consulta}”`}
          </h2>
        </div>

        {/* Só a etapa atual é anunciada ao leitor de tela, uma vez por troca. */}
        <p role="status" aria-live="polite" className="sr-only">
          {tudoFeito ? "Análise pronta." : `${ETAPAS[atual].texto}…`}
        </p>

        <ol aria-hidden className="mt-4 flex flex-col gap-2.5">
          {ETAPAS.map((etapa, i) => {
            const feita = i < atual;
            const emAndamento = i === atual;
            return (
              <li
                key={etapa.texto}
                className={`flex items-center gap-3 text-corpo transition-colors duration-300 ${
                  feita ? "text-rotulo-2" : emAndamento ? "text-rotulo" : "text-rotulo-3"
                }`}
              >
                <span className="flex size-5 shrink-0 items-center justify-center">
                  {feita ? (
                    <Check className="size-4 animate-surgir text-positivo" strokeWidth={2.5} />
                  ) : emAndamento ? (
                    <span className="size-2 animate-pulso rounded-full bg-destaque" />
                  ) : (
                    <span className="size-2 rounded-full bg-preenchimento" />
                  )}
                </span>
                <span key={emAndamento ? "atual" : "fixa"} className={emAndamento ? "animate-surgir" : undefined}>
                  {etapa.texto}
                  {emAndamento ? "…" : ""}
                </span>
              </li>
            );
          })}
        </ol>

        <p
          className={`mt-4 text-nota text-rotulo-2 transition-opacity duration-500 ${demorando ? "opacity-100" : "opacity-0"}`}
          aria-hidden={!demorando}
        >
          A primeira consulta liga o servidor do Databricks e pode levar até meio minuto. As próximas são rápidas.
        </p>
      </section>

      <div aria-hidden className="flex flex-col gap-8 opacity-60">
        <EsqueletoSecao linhas={3} />
        <EsqueletoSecao linhas={6} />
      </div>
    </div>
  );
}
