/**
 * Logo de um ativo (lib/logos). Ícones de ticker são quadrados com fundo próprio e ganham cantos
 * arredondados; logotipos horizontais aparecem sem fundo, com a versão do tema escuro quando há.
 * Decorativo por padrão (alt vazio): o texto ao lado já diz qual é o ativo.
 */

import Image from "next/image";

import type { Logo } from "@/lib/logos";

export function LogoAtivo({ logo, tamanho = 32, rotulo }: { logo: Logo; tamanho?: number; rotulo?: string }) {
  // Logotipo horizontal: altura proporcional ao quadro, até 3,5× a largura do ícone.
  const escala = logo.icone ? tamanho / logo.largura : Math.min((tamanho * 0.7) / logo.altura, (tamanho * 3.5) / logo.largura, 1.4);
  const largura = Math.round(logo.largura * escala);
  const altura = Math.round(logo.altura * escala);
  const alt = rotulo ?? "";
  const comum = { width: largura, height: altura, unoptimized: true, style: { width: largura, height: altura } } as const;

  return (
    <span className="flex shrink-0 items-center" style={{ height: tamanho }}>
      <Image
        {...comum}
        src={logo.src}
        alt={alt}
        className={`${logo.icone ? "rounded-[22%] shadow-[0_0_0_0.5px_var(--separator)]" : ""} ${logo.srcEscuro ? "dark:hidden" : ""} ${logo.brancoNoEscuro ? "dark:brightness-0 dark:invert" : ""}`}
      />
      {logo.srcEscuro ? <Image {...comum} src={logo.srcEscuro} alt={alt} className="hidden dark:block" /> : null}
    </span>
  );
}
