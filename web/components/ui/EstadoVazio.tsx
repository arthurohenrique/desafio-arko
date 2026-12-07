/** Estado vazio: ícone, título e uma frase que diz o que fazer em seguida. */

import type { ReactNode } from "react";

export function EstadoVazio({ icone, titulo, children }: { icone: ReactNode; titulo: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
      <span aria-hidden className="mb-1 text-rotulo-3 [&_svg]:size-12">
        {icone}
      </span>
      <p className="text-titulo-3 font-semibold text-rotulo">{titulo}</p>
      {children ? <div className="max-w-md text-subtitulo text-rotulo-2">{children}</div> : null}
    </div>
  );
}
