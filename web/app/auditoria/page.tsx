import { ClipboardList } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { Suspense } from "react";

import { CabecalhoPagina, Conteudo } from "@/components/casca/Casca";
import { Aviso } from "@/components/ui/Aviso";
import { EsqueletoSecao } from "@/components/ui/Esqueleto";
import { EstadoVazio } from "@/components/ui/EstadoVazio";
import { Secao } from "@/components/ui/ListaAgrupada";
import { LogoAtivo } from "@/components/ui/LogoAtivo";
import { SeloVeredito, type ValorVeredito } from "@/components/ui/SeloVeredito";
import { ultimasConsultas } from "@/lib/dados/auditoria";
import { filosofia } from "@/lib/dados/consultas";
import { dataHora, formatarNumero } from "@/lib/formato";
import { logoDoAtivo } from "@/lib/logos";
import { linkDaConsulta } from "@/lib/url";

export const metadata: Metadata = { title: "Auditoria" };

/** Nome de cada objetivo (config.objetivos, no Databricks); sem resposta, a tela mostra o código. */
async function nomesDosObjetivos(): Promise<Map<string, string>> {
  try {
    const { objetivos } = await filosofia();
    return new Map(objetivos.map((o) => [o.codigo, o.nome]));
  } catch (erro) {
    console.error(erro);
    return new Map();
  }
}

async function ListaConsultas() {
  await connection();
  let consultas;
  const objetivos = nomesDosObjetivos();
  try {
    consultas = await ultimasConsultas(100);
  } catch (erro) {
    console.error(erro);
    return (
      <Aviso tipo="erro" titulo="Não consegui ler a auditoria">
        O Supabase não respondeu. Recarregue a página em alguns segundos.
      </Aviso>
    );
  }

  if (consultas === null) {
    return (
      <Aviso tipo="atencao" titulo="Auditoria desligada">
        Defina <code className="font-mono">SUPABASE_URL</code> e <code className="font-mono">SUPABASE_SECRET_KEY</code> e aplique a migração em{" "}
        <code className="font-mono">web/supabase/migrations</code>. As análises continuam funcionando sem ela.
      </Aviso>
    );
  }

  if (!consultas.length) {
    return (
      <div className="rounded-grupo bg-celula">
        <EstadoVazio icone={<ClipboardList />} titulo="Nenhuma consulta ainda">
          As análises feitas em{" "}
          <Link href="/" className="text-destaque underline-offset-2 hover:underline">
            Analisar
          </Link>{" "}
          aparecem aqui, com o veredito e as regras que decidiram.
        </EstadoVazio>
      </div>
    );
  }

  const nomeObjetivo = await objetivos;

  return (
    <Secao titulo={`Últimas ${consultas.length} consultas`} rodape="Guardamos só o que a aplicação produziu: texto digitado, ativo identificado, veredito e regras decisivas.">
      <ul>
        {consultas.map((c) => (
          <li key={c.id} className="linha pl-4">
            <Link
              href={linkDaConsulta(c.texto)}
              className="flex min-h-alvo flex-col gap-1 border-separador py-3 pr-4 hover:bg-preenchimento-3 [.linha+.linha>&]:border-t"
            >
              <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="flex min-w-0 items-center gap-2 text-manchete font-semibold text-rotulo">
                  {(() => {
                    const logo = logoDoAtivo({ ticker: c.ativo_id, nomes: [c.ativo_nome, c.texto] });
                    return logo ? <LogoAtivo logo={logo} tamanho={24} /> : null;
                  })()}
                  {c.texto}
                </span>
                <span className="numeros text-nota text-rotulo-2">{dataHora(c.criado_em)}</span>
              </span>
              <span className="flex flex-wrap items-center gap-2">
                {c.veredito ? (
                  <SeloVeredito veredito={c.veredito as ValorVeredito} />
                ) : (
                  <span className="rounded-full bg-negativo-suave px-2.5 py-1 text-subtitulo font-semibold text-negativo">Erro</span>
                )}
                <span className="text-subtitulo text-rotulo-2">
                  {[c.ativo_nome, c.objetivo && (nomeObjetivo.get(c.objetivo) ?? c.objetivo), `${formatarNumero(c.duracao_ms / 1000)} s`].filter(Boolean).join(" · ")}
                </span>
              </span>
              {c.regras_decisivas?.length ? (
                <span className="font-mono text-legenda text-rotulo-2">{(c.regras_decisivas as string[]).join(", ")}</span>
              ) : null}
              {c.erro ? <span className="text-nota text-negativo">{c.erro}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </Secao>
  );
}

export default function Pagina() {
  return (
    <Conteudo>
      <CabecalhoPagina titulo="Auditoria" subtitulo="Cada análise feita, com o veredito e as regras que pesaram." />
      <Suspense fallback={<EsqueletoSecao linhas={6} />}>
        <ListaConsultas />
      </Suspense>
    </Conteudo>
  );
}
