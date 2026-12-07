"use client";

/**
 * Tela de análise: busca em texto livre, estados de carregamento e erro, e o resultado.
 * A consulta fica na URL (?q=) para a análise poder ser compartilhada e recarregada.
 */

import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { CampoBusca } from "@/components/ui/CampoBusca";
import { Esqueleto, EsqueletoSecao } from "@/components/ui/Esqueleto";
import type { RespostaAnalise } from "@/lib/dados/analisar";

import { Resultado } from "./Resultado";

const EXEMPLOS = [
  "CDB Banco Itaú 100% CDI liquidez diária",
  "CDB Banco Pequeno S.A. 130% CDI vencimento 2028",
  "HGLG11",
  "Tesouro IPCA+ 2045",
  "LCI Banco Inter 95% CDI vencimento 2027",
  "MXRF11",
  "Petrobras",
];

type Estado =
  | { tipo: "inicial" }
  | { tipo: "carregando"; consulta: string }
  | { tipo: "ok"; resposta: RespostaAnalise }
  | { tipo: "erro"; consulta: string; mensagem: string };

export function Analisador() {
  const [texto, setTexto] = useState("");
  const [estado, setEstado] = useState<Estado>({ tipo: "inicial" });
  const pedido = useRef<AbortController | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);

  async function analisar(consulta: string, { atualizarUrl = true } = {}) {
    pedido.current?.abort();
    const controle = new AbortController();
    pedido.current = controle;
    setTexto(consulta);
    setEstado({ tipo: "carregando", consulta });
    if (atualizarUrl) window.history.pushState(null, "", `/?q=${encodeURIComponent(consulta)}`);

    try {
      const resposta = await fetch("/api/analisar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: consulta }),
        signal: controle.signal,
      });
      const corpo = await resposta.json().catch(() => null);
      if (!resposta.ok) {
        setEstado({ tipo: "erro", consulta, mensagem: corpo?.erro ?? "Algo deu errado ao analisar este ativo." });
        return;
      }
      setEstado({ tipo: "ok", resposta: corpo as RespostaAnalise });
    } catch (erro) {
      if (controle.signal.aborted) return;
      console.error(erro);
      setEstado({ tipo: "erro", consulta, mensagem: "Sem conexão com o servidor. Verifique a internet e tente de novo." });
    }
  }

  // Abre a análise da URL (link compartilhado, voltar/avançar) e acorda o warehouse.
  useEffect(() => {
    const daUrl = () => new URLSearchParams(window.location.search).get("q")?.trim() ?? "";
    const inicial = daUrl();
    // A URL é estado externo: só existe no navegador, então a análise inicial começa aqui.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (inicial) void analisar(inicial, { atualizarUrl: false });
    else void fetch("/api/warmup").catch(() => undefined);

    function aoNavegar() {
      const q = daUrl();
      if (q) void analisar(q, { atualizarUrl: false });
      else {
        pedido.current?.abort();
        setTexto("");
        setEstado({ tipo: "inicial" });
      }
    }
    window.addEventListener("popstate", aoNavegar);
    return () => window.removeEventListener("popstate", aoNavegar);
  }, []);

  // Leva o foco ao título do resultado, para leitores de tela anunciarem a resposta.
  useEffect(() => {
    if (estado.tipo === "ok") titulo.current?.focus();
  }, [estado]);

  return (
    <div className="flex flex-col gap-6">
      <CampoBusca
        valor={texto}
        aoMudar={setTexto}
        aoEnviar={(v) => void analisar(v)}
        rotulo="Ativo para analisar"
        exemplo="Ex.: CDB Banco Inter 110% CDI liquidez diária"
        autoFocus
      />

      {estado.tipo === "inicial" ? (
        <div>
          <p id="titulo-exemplos" className="mb-2 text-nota text-rotulo-2">
            Exemplos
          </p>
          <ul aria-labelledby="titulo-exemplos" className="flex flex-wrap gap-2">
            {EXEMPLOS.map((exemplo) => (
              <li key={exemplo}>
                <button
                  type="button"
                  onClick={() => void analisar(exemplo)}
                  className="flex min-h-alvo items-center rounded-full bg-celula px-4 text-subtitulo text-rotulo shadow-[0_0_0_0.5px_var(--separator)] hover:bg-preenchimento-3"
                >
                  {exemplo}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {estado.tipo === "carregando" ? (
        <div role="status" aria-live="polite" className="flex flex-col gap-8">
          <p className="sr-only">Analisando “{estado.consulta}”…</p>
          <div aria-hidden className="rounded-grupo bg-celula p-5">
            <Esqueleto className="h-3 w-32" />
            <Esqueleto className="mt-2 h-6 w-3/5" />
            <Esqueleto className="mt-4 h-8 w-48 rounded-full" />
            <Esqueleto className="mt-4 h-4 w-full" />
            <Esqueleto className="mt-2 h-4 w-4/5" />
          </div>
          <EsqueletoSecao linhas={3} />
          <EsqueletoSecao linhas={6} />
          <p aria-hidden className="text-center text-nota text-rotulo-2">
            Consultando o Databricks. A primeira consulta do dia pode levar alguns segundos.
          </p>
        </div>
      ) : null}

      {estado.tipo === "erro" ? (
        <Aviso
          tipo="erro"
          titulo="Não deu para analisar agora"
          acao={
            <Botao estilo="tingido" icone={<RefreshCw aria-hidden className="size-4" />} onClick={() => void analisar(estado.consulta, { atualizarUrl: false })}>
              Tentar de novo
            </Botao>
          }
        >
          {estado.mensagem}
        </Aviso>
      ) : null}

      {/* Ativo não identificado também chega aqui: o motor responde "não recomenda" e diz o que faltou. */}
      {estado.tipo === "ok" ? <Resultado resposta={estado.resposta} titulo={titulo} /> : null}
    </div>
  );
}
