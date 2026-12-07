/**
 * Lista agrupada com cantos arredondados ("inset grouped" do HIG): seções com cabeçalho e rodapé
 * curtos, linhas com rótulo à esquerda e valor à direita, separadas por uma linha fina recuada.
 */

import { useId, type ReactNode } from "react";

interface SecaoProps {
  titulo?: ReactNode;
  rodape?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Usa <dl> quando as linhas são pares rótulo/valor. */
  definicoes?: boolean;
}

export function Secao({ titulo, rodape, children, className = "", definicoes = false }: SecaoProps) {
  const Lista = definicoes ? "dl" : "div";
  const id = useId();
  return (
    <section aria-labelledby={titulo ? id : undefined} className={`w-full ${className}`}>
      {titulo ? <h2 id={id} className="mb-1.5 px-4 text-nota font-normal uppercase tracking-wide text-rotulo-2">{titulo}</h2> : null}
      <Lista className="overflow-hidden rounded-grupo bg-celula">{children}</Lista>
      {rodape ? <p className="mt-1.5 px-4 text-nota text-rotulo-2">{rodape}</p> : null}
    </section>
  );
}

interface LinhaProps {
  rotulo: ReactNode;
  valor?: ReactNode;
  icone?: ReactNode;
  detalhe?: ReactNode;
  /** Linha de definição (dentro de <Secao definicoes>). */
  definicao?: boolean;
}

/** Linha com rótulo e valor; a linha separadora começa depois do recuo do texto, como no iOS. */
export function Linha({ rotulo, valor, icone, detalhe, definicao = false }: LinhaProps) {
  if (definicao) {
    // Dentro de <dl>, o HTML só aceita um nível de <div> em volta de <dt>/<dd>; o separador recuado
    // vira um pseudo-elemento em vez de uma borda num div interno.
    return (
      <div className="linha relative flex min-h-alvo flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-4 py-3 [.linha+&]:before:absolute [.linha+&]:before:left-4 [.linha+&]:before:right-0 [.linha+&]:before:top-0 [.linha+&]:before:border-t [.linha+&]:before:border-separador [.linha+&]:before:content-['']">
        <dt className="min-w-0 text-corpo text-rotulo">
          {rotulo}
          {detalhe ? <span className="mt-0.5 block text-subtitulo text-rotulo-2">{detalhe}</span> : null}
        </dt>
        {valor !== undefined ? <dd className="numeros text-right text-corpo text-rotulo-2">{valor}</dd> : null}
      </div>
    );
  }
  const Rotulo = "div";
  const Valor = "div";
  return (
    <div className="linha flex min-h-alvo items-start gap-3 pl-4">
      {icone ? <span className="mt-3 shrink-0 text-rotulo-2">{icone}</span> : null}
      <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 border-separador py-3 pr-4 [.linha+.linha>&]:border-t">
        <Rotulo className="min-w-0 text-corpo text-rotulo">
          {rotulo}
          {detalhe ? <span className="mt-0.5 block text-subtitulo text-rotulo-2">{detalhe}</span> : null}
        </Rotulo>
        {valor !== undefined ? <Valor className="numeros text-right text-corpo text-rotulo-2">{valor}</Valor> : null}
      </div>
    </div>
  );
}
