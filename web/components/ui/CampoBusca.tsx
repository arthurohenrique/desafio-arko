"use client";

/**
 * Campo de busca do HIG: ícone de lupa, texto de exemplo que diz o que dá para buscar, botão de
 * limpar e envio pelo Enter. O rótulo existe para leitores de tela mesmo quando não aparece.
 */

import { Search, X } from "lucide-react";
import { useId, useRef, type FormEvent } from "react";

interface CampoBuscaProps {
  valor: string;
  aoMudar: (valor: string) => void;
  aoEnviar: (valor: string) => void;
  rotulo: string;
  exemplo: string;
  desabilitado?: boolean;
  autoFocus?: boolean;
}

export function CampoBusca({ valor, aoMudar, aoEnviar, rotulo, exemplo, desabilitado, autoFocus }: CampoBuscaProps) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);

  function enviar(evento: FormEvent) {
    evento.preventDefault();
    if (valor.trim()) aoEnviar(valor.trim());
  }

  return (
    <form role="search" onSubmit={enviar} className="w-full">
      <label htmlFor={id} className="sr-only">
        {rotulo}
      </label>
      {/* Foco como no campo de busca do iOS: sem contorno; o fundo escurece um pouco e o cursor aparece. */}
      <div className="flex min-h-alvo items-center gap-2 rounded-controle bg-preenchimento-3 px-3 transition-colors focus-within:bg-preenchimento-2">
        <Search aria-hidden className="size-5 shrink-0 text-rotulo-2" strokeWidth={2.2} />
        <input
          ref={entrada}
          id={id}
          type="search"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus={autoFocus}
          disabled={desabilitado}
          value={valor}
          onChange={(e) => aoMudar(e.target.value)}
          placeholder={exemplo}
          maxLength={200}
          className="min-w-0 flex-1 bg-transparent py-2.5 text-corpo text-rotulo outline-none placeholder:text-rotulo-2 [&::-webkit-search-cancel-button]:hidden"
        />
        {valor && !desabilitado ? (
          <button
            type="button"
            onClick={() => {
              aoMudar("");
              entrada.current?.focus();
            }}
            aria-label="Limpar a busca"
            className="-mr-2 flex size-alvo shrink-0 items-center justify-center rounded-full text-rotulo-3 hover:text-rotulo-2"
          >
            <span className="flex size-5 items-center justify-center rounded-full bg-rotulo-3 text-celula">
              <X aria-hidden className="size-3.5" strokeWidth={3} />
            </span>
          </button>
        ) : null}
      </div>
    </form>
  );
}
