/**
 * Marcadores de carregamento: blocos no lugar do conteúdo, para a tela nunca ficar em branco
 * (HIG, Loading). Pulsam devagar; sem animação quando o sistema pede menos movimento.
 */

export function Esqueleto({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`animate-pulso rounded-md bg-preenchimento-2 ${className}`} />;
}

/** Esqueleto de uma seção de lista agrupada com `linhas` linhas. */
export function EsqueletoSecao({ linhas = 4 }: { linhas?: number }) {
  return (
    <div aria-hidden className="w-full">
      <Esqueleto className="mb-2 ml-4 h-3 w-28" />
      <div className="overflow-hidden rounded-grupo bg-celula">
        {Array.from({ length: linhas }, (_, i) => (
          <div key={i} className="flex min-h-alvo items-center justify-between gap-4 border-separador px-4 py-3 [&+&]:border-t">
            <Esqueleto className="h-4 w-2/5" />
            <Esqueleto className="h-4 w-1/4" />
          </div>
        ))}
      </div>
    </div>
  );
}
