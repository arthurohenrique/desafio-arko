import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";

import { CabecalhoPagina, Conteudo } from "@/components/casca/Casca";
import { Aviso } from "@/components/ui/Aviso";
import { EsqueletoSecao } from "@/components/ui/Esqueleto";
import { Linha, Secao } from "@/components/ui/ListaAgrupada";
import { filosofia } from "@/lib/dados/consultas";
import { parametrosDetalhados } from "@/lib/dados/painel";
import type { Efeito, Regra } from "@/lib/engine/tipos";

export const metadata: Metadata = { title: "Regras" };

const SECOES: Record<string, string> = {
  "4.1": "Ordem de alocação",
  "4.2": "Reserva de emergência",
  "4.3": "Renda fixa",
  "4.4": "Fundos de investimento",
  "4.5": "Fundos imobiliários",
  "4.6": "Ações",
};

const EFEITOS: Record<Efeito, { rotulo: string; cor: string; explicacao: string }> = {
  veta: { rotulo: "Veto", cor: "bg-negativo-suave text-negativo", explicacao: "se violada, não recomenda" },
  condiciona: { rotulo: "Condição", cor: "bg-atencao-suave text-atencao", explicacao: "se violada, recomenda com condição" },
  objetivo: { rotulo: "Objetivo", cor: "bg-destaque-suave text-destaque", explicacao: "se atendida, define o objetivo" },
  informa: { rotulo: "Informativa", cor: "bg-neutro-suave text-neutro", explicacao: "só aparece na resposta" },
};

const json = (valor: unknown) => JSON.stringify(valor, null, 2);

function CartaoRegra({ regra }: { regra: Regra }) {
  const efeito = EFEITOS[regra.efeito];
  return (
    <li className="linha pl-4">
      <div className="border-separador py-3 pr-4 [.linha+.linha>&]:border-t">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <h3 className="text-manchete font-semibold text-rotulo">{regra.nome}</h3>
          <span className={`rounded-full px-2 py-0.5 text-legenda font-semibold ${efeito.cor}`}>{efeito.rotulo}</span>
        </div>
        <p className="mt-0.5 text-nota text-rotulo-2">
          <code className="font-mono">{regra.id}</code> · {regra.classes.join(", ")} · prioridade {regra.prioridade}
          {regra.objetivo ? ` · objetivo ${regra.objetivo}` : ""}
        </p>
        {regra.mensagemFalha ? <p className="mt-1 text-subtitulo text-rotulo">Se violada: {regra.mensagemFalha}</p> : null}
        {regra.alternativa ? <p className="mt-1 text-subtitulo text-rotulo-2">Alternativa: {regra.alternativa}</p> : null}
        <details className="mt-1">
          <summary className="flex min-h-alvo cursor-pointer items-center text-subtitulo text-destaque">Ver condição (JSON Logic)</summary>
          <dl className="grid gap-2 text-nota">
            <div>
              <dt className="text-rotulo-2">Aplica-se quando</dt>
              <dd>
                <pre className="overflow-x-auto rounded-controle bg-preenchimento-3 p-2 font-mono text-legenda text-rotulo">{json(regra.aplicaSe)}</pre>
              </dd>
            </div>
            <div>
              <dt className="text-rotulo-2">Passa quando</dt>
              <dd>
                <pre className="overflow-x-auto rounded-controle bg-preenchimento-3 p-2 font-mono text-legenda text-rotulo">{json(regra.passa)}</pre>
              </dd>
            </div>
            <div>
              <dt className="text-rotulo-2">Dados exigidos</dt>
              <dd className="text-rotulo">
                {regra.requer.length ? regra.requer.map((r) => <code key={r} className="mr-2 font-mono">{r}</code>) : "nenhum"} · sem os dados:{" "}
                {regra.seFaltarDado === "reprova" ? "reprova" : "ignora a regra"}
              </dd>
            </div>
          </dl>
        </details>
      </div>
    </li>
  );
}

async function ConteudoRegras() {
  await connection();
  let dados;
  try {
    const [f, parametros] = await Promise.all([filosofia(), parametrosDetalhados()]);
    dados = { ...f, parametros };
  } catch (erro) {
    console.error(erro);
    return (
      <Aviso tipo="erro" titulo="Não consegui ler as regras">
        O Databricks não respondeu. Recarregue a página em alguns segundos.
      </Aviso>
    );
  }
  const { regras, objetivos, parametros } = dados;
  const secoes = [...new Set(regras.map((r) => r.secao))].sort();

  return (
    <div className="flex flex-col gap-8">
      <p className="px-4 text-subtitulo text-rotulo-2">
        {regras.length} regras e {parametros.length} parâmetros, lidos de <code className="font-mono">config.regras</code> e{" "}
        <code className="font-mono">config.parametros</code>. Mudar uma regra é mudar uma linha na tabela: o código não tem nenhum ativo escrito.
      </p>

      <Secao titulo="Como uma regra pesa no veredito" definicoes>
        {Object.values(EFEITOS).map((e) => (
          <Linha key={e.rotulo} rotulo={<span className={`rounded-full px-2 py-0.5 text-legenda font-semibold ${e.cor}`}>{e.rotulo}</span>} valor={e.explicacao} definicao />
        ))}
      </Secao>

      <Secao titulo="4.1 Ordem de alocação (objetivos)" rodape="O objetivo do ativo é o primeiro desta ordem cuja regra de objetivo ele atende.">
        <ol>
          {objetivos.map((o) => (
            <li key={o.codigo} className="linha flex gap-3 pl-4">
              <span className="mt-3 flex size-6 shrink-0 items-center justify-center rounded-full bg-destaque-suave text-nota font-semibold text-destaque">{o.ordem}</span>
              <div className="flex-1 border-separador py-3 pr-4 [.linha+.linha>&]:border-t">
                <p className="text-manchete font-semibold text-rotulo">{o.nome}</p>
                <p className="text-subtitulo text-rotulo-2">{o.descricao}</p>
              </div>
            </li>
          ))}
        </ol>
      </Secao>

      {secoes.map((secao) => (
        <Secao key={secao} titulo={`${secao} ${SECOES[secao] ?? ""} · regras`}>
          <ul>
            {regras
              .filter((r) => r.secao === secao)
              .map((r) => (
                <CartaoRegra key={r.id} regra={r} />
              ))}
          </ul>
        </Secao>
      ))}

      <Secao titulo="Parâmetros" rodape="Valores usados dentro das regras (limites, listas, alíquotas). Mudá-los muda a avaliação sem mexer no código." definicoes>
        {parametros.map((p) => (
          <Linha
            key={p.chave}
            rotulo={<code className="font-mono text-subtitulo">{p.chave}</code>}
            detalhe={`${p.descricao} (seção ${p.secao})`}
            valor={<code className="font-mono text-subtitulo">{p.valor}</code>}
            definicao
          />
        ))}
      </Secao>
    </div>
  );
}

export default function Pagina() {
  return (
    <Conteudo>
      <CabecalhoPagina titulo="Regras" subtitulo="A filosofia de investimento da casa, como dados." />
      <Suspense
        fallback={
          <div className="flex flex-col gap-8">
            <EsqueletoSecao linhas={4} />
            <EsqueletoSecao linhas={5} />
          </div>
        }
      >
        <ConteudoRegras />
      </Suspense>
    </Conteudo>
  );
}
