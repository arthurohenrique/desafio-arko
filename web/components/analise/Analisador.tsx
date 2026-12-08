"use client";

/**
 * Tela de análise: busca em texto livre, estados de carregamento e erro, e o resultado.
 * O endereço fica sempre limpo (só o domínio): a consulta vai no estado do histórico (lib/url.ts), e
 * Voltar, Avançar e recarregar continuam reabrindo a análise.
 */

import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { CampoBusca } from "@/components/ui/CampoBusca";
import { Esqueleto, EsqueletoSecao } from "@/components/ui/Esqueleto";
import type { RespostaAnalise } from "@/lib/dados/analisar";
import { interpretar } from "@/lib/engine/parser";
import { consultaAtual } from "@/lib/url";

import { CardsExemplos } from "./CardsExemplos";
import { Resultado } from "./Resultado";

/** Avisa quando a entrada do histórico muda: Navigation API (cobre o pushState do Next e o nosso) e, sem ela, popstate. */
function assinarUrl(aviso: () => void) {
  const navegacao = (window as unknown as { navigation?: EventTarget }).navigation;
  // O Next grava o histórico dentro de um useInsertionEffect, e a Navigation API avisa na mesma hora.
  // Atualizar o React ali é proibido ("useInsertionEffect must not schedule updates"): adia o aviso.
  const adiado = () => queueMicrotask(aviso);
  navegacao?.addEventListener("currententrychange", adiado);
  window.addEventListener("popstate", adiado);
  return () => {
    navegacao?.removeEventListener("currententrychange", adiado);
    window.removeEventListener("popstate", adiado);
  };
}

const lerConsultaDaUrl = () => consultaAtual(window.history.state, window.location.search);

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
  /** Última consulta da URL já tratada (null antes da primeira), para não analisar duas vezes. */
  const tratada = useRef<string | null>(null);

  /** Texto que filtra os cards, com uma pequena espera depois da última tecla (a partir de 2 letras). */
  const [buscaCards, setBuscaCards] = useState("");
  /** Enter com um nome só parecido: a tela espera a pessoa escolher um dos cards. */
  const [escolha, setEscolha] = useState<string | null>(null);
  useEffect(() => {
    const espera = setTimeout(() => setBuscaCards(texto.trim().length >= 2 ? texto.trim() : ""), 300);
    return () => clearTimeout(espera);
  }, [texto]);

  /**
   * Enter na busca (regra combinada com o desafio, seção 2.1 e item de ativo desconhecido):
   * - texto com características (CDB, Tesouro, fundo, ação, taxa, ticker, CNPJ): analisa direto;
   * - nome exato de um ativo da base ("Petrobras", "Vale"): analisa direto;
   * - nome só parecido ("petrob", "kinea"): não analisa; mostra os cards que casam e espera o clique;
   * - nada parecido na base: analisa, e a resposta diz honestamente que não encontrou.
   */
  async function enviar(consulta: string) {
    setEscolha(null);
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
    const interp = interpretar(consulta, hoje);
    if (interp.classe || interp.ticker || interp.cnpj) return void analisar(consulta);
    try {
      const resposta = await fetch(`/api/exemplos?pagina=0&busca=${encodeURIComponent(consulta)}`);
      const corpo = (await resposta.json()) as { itens?: unknown[]; exato?: boolean };
      if (resposta.ok && !corpo.exato && corpo.itens?.length) {
        setBuscaCards(consulta);
        setEscolha(consulta);
        return;
      }
    } catch {
      // Sem a lista, segue para a análise: ela responde com o que conseguir identificar.
    }
    void analisar(consulta);
  }

  /** Card de exemplo: analisa na hora. Volta ao topo, onde a resposta aparece (a lista pode estar longe). */
  function analisarExemplo(exemplo: string) {
    window.scrollTo({ top: 0 });
    void analisar(exemplo);
  }

  /** Tela inicial (busca vazia e exemplos). Na abertura do site, aproveita para acordar o warehouse. */
  function voltarAoInicio(abertura: boolean) {
    pedido.current?.abort();
    setTexto("");
    setEstado({ tipo: "inicial" });
    if (abertura) void fetch("/api/warmup").catch(() => undefined);
    else window.scrollTo({ top: 0 });
  }

  async function analisar(consulta: string, { atualizarUrl = true } = {}) {
    pedido.current?.abort();
    const controle = new AbortController();
    pedido.current = controle;
    setTexto(consulta);
    setEscolha(null);
    setEstado({ tipo: "carregando", consulta });
    if (atualizarUrl) {
      tratada.current = consulta; // a URL vai mudar por causa desta análise: não analisar de novo
      window.history.pushState({ consulta }, "", "/");
    }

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

  // A consulta da entrada do histórico manda na tela: Voltar/Avançar, recarregar e o título do site
  // (que leva a uma entrada nova, sem consulta). Mudou, a tela analisa o novo ativo ou volta ao início.
  const consultaNaUrl = useSyncExternalStore(assinarUrl, lerConsultaDaUrl, () => "");
  useEffect(() => {
    if (consultaNaUrl === tratada.current) return;
    const primeira = tratada.current === null;
    tratada.current = consultaNaUrl;
    // Link de entrada (/?q=..., ex.: da auditoria): guarda a consulta no histórico e limpa o endereço,
    // sem criar outra entrada.
    if (consultaNaUrl && new URLSearchParams(window.location.search).has("q")) {
      window.history.replaceState({ ...window.history.state, consulta: consultaNaUrl }, "", "/");
    }
    if (consultaNaUrl) void analisar(consultaNaUrl, { atualizarUrl: false });
    else voltarAoInicio(primeira);
  }, [consultaNaUrl]);

  // Leva o foco ao título do resultado, para leitores de tela anunciarem a resposta.
  useEffect(() => {
    if (estado.tipo === "ok") titulo.current?.focus();
  }, [estado]);

  // Cards aparecem na tela inicial e sempre que o texto do campo não é mais o da análise mostrada
  // (a pessoa começou a digitar outra coisa ou limpou o campo).
  const consultaExibida = estado.tipo === "ok" ? estado.resposta.consulta : estado.tipo === "inicial" ? "" : estado.consulta;
  const modoBusca = estado.tipo === "inicial" || texto.trim() !== consultaExibida.trim();

  return (
    <div className="flex flex-col gap-6">
      <CampoBusca
        valor={texto}
        aoMudar={(v) => {
          setTexto(v);
          setEscolha(null);
        }}
        aoEnviar={(v) => void enviar(v)}
        rotulo="Ativo para analisar"
        exemplo="Ex.: CDB Banco Inter 110% CDI liquidez diária"
        autoFocus
      />

      {modoBusca ? (
        <>
          {escolha ? (
            <Aviso tipo="info" titulo={`Não achei um ativo chamado “${escolha}”`}>
              Escolha um dos ativos abaixo, complete o nome ou descreva o produto (ex.: “CDB Banco Inter 110% CDI”).
            </Aviso>
          ) : null}
          <CardsExemplos key={buscaCards} busca={buscaCards} aoEscolher={analisarExemplo} />
        </>
      ) : null}

      {!modoBusca && estado.tipo === "carregando" ? (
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

      {!modoBusca && estado.tipo === "erro" ? (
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
      {!modoBusca && estado.tipo === "ok" ? <Resultado resposta={estado.resposta} titulo={titulo} /> : null}
    </div>
  );
}
