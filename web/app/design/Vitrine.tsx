"use client";

/** Vitrine interativa dos componentes do design system (busca e controle segmentado têm estado). */

import { Building2, Inbox, RefreshCw } from "lucide-react";
import { useState } from "react";

import { Aviso } from "@/components/ui/Aviso";
import { Botao } from "@/components/ui/Botao";
import { CampoBusca } from "@/components/ui/CampoBusca";
import { ControleSegmentado } from "@/components/ui/ControleSegmentado";
import { Esqueleto, EsqueletoSecao } from "@/components/ui/Esqueleto";
import { EstadoVazio } from "@/components/ui/EstadoVazio";
import { Linha, Secao } from "@/components/ui/ListaAgrupada";
import { SeloVeredito } from "@/components/ui/SeloVeredito";

const CORES = [
  ["--grouped-background", "Fundo (agrupado)"],
  ["--secondary-grouped-background", "Célula"],
  ["--label", "Rótulo"],
  ["--secondary-label", "Rótulo secundário"],
  ["--separator", "Separador"],
  ["--tint", "Destaque"],
  ["--positivo", "Positivo"],
  ["--atencao", "Atenção"],
  ["--negativo", "Negativo"],
] as const;

const TEXTOS = [
  ["text-titulo-grande font-bold", "Título grande · 34"],
  ["text-titulo-1 font-bold", "Título 1 · 28"],
  ["text-titulo-2 font-bold", "Título 2 · 22"],
  ["text-titulo-3 font-semibold", "Título 3 · 20"],
  ["text-manchete font-semibold", "Manchete · 17"],
  ["text-corpo", "Corpo · 17"],
  ["text-chamada", "Chamada · 16"],
  ["text-subtitulo", "Subtítulo · 15"],
  ["text-nota", "Nota · 13"],
  ["text-legenda", "Legenda · 12"],
] as const;

export function Vitrine() {
  const [busca, setBusca] = useState("");
  const [janela, setJanela] = useState<12 | 24 | 36>(12);
  const [enviado, setEnviado] = useState<string | null>(null);

  return (
    <div className="flex flex-col gap-8">
      <Secao titulo="Busca" rodape={enviado ? `Enviado: ${enviado}` : "Enter envia; o x limpa."}>
        <div className="p-4">
          <CampoBusca valor={busca} aoMudar={setBusca} aoEnviar={setEnviado} rotulo="Ativo" exemplo="Ex.: CDB Banco Inter 110% CDI liquidez diária" />
        </div>
      </Secao>

      <Secao titulo="Controle segmentado" rodape="Setas do teclado mudam a escolha.">
        <div className="p-4">
          <ControleSegmentado
            rotulo="Janela de rentabilidade"
            valor={janela}
            aoMudar={setJanela}
            opcoes={[
              { valor: 12, rotulo: "12 meses" },
              { valor: 24, rotulo: "24 meses" },
              { valor: 36, rotulo: "36 meses" },
            ]}
          />
        </div>
      </Secao>

      <Secao titulo="Vereditos" rodape="Cada veredito tem ícone, cor e texto próprios; a cor nunca é o único sinal.">
        <div className="flex flex-wrap gap-2 p-4">
          <SeloVeredito veredito="RECOMENDA" tamanho="grande" />
          <SeloVeredito veredito="RECOMENDA_COM_CONDICAO" tamanho="grande" />
          <SeloVeredito veredito="NAO_RECOMENDA" tamanho="grande" />
        </div>
      </Secao>

      <Secao titulo="Botões">
        <div className="flex flex-wrap gap-2 p-4">
          <Botao>Analisar</Botao>
          <Botao estilo="tingido" icone={<RefreshCw aria-hidden className="size-4" />}>
            Tentar de novo
          </Botao>
          <Botao estilo="simples">Ver regras</Botao>
          <Botao carregando>Analisando</Botao>
          <Botao disabled>Desabilitado</Botao>
        </div>
      </Secao>

      <Secao titulo="Lista agrupada" definicoes>
        <Linha definicao rotulo="Emissor" valor="Banco Sintético S.A." />
        <Linha definicao rotulo="Segmento prudencial (BCB)" valor="S1" />
        <Linha definicao rotulo="Taxa" valor="110% do CDI" />
        <Linha definicao rotulo="Liquidez" valor="Diária (D+0)" detalhe="Resgate no mesmo dia" />
      </Secao>

      <div className="flex flex-col gap-3">
        <Aviso titulo="Simulação">Este produto não tem histórico público; o gráfico aplica a taxa ao CDI real.</Aviso>
        <Aviso tipo="atencao" titulo="Só o ano de vencimento foi informado">Considerei o meio do ano.</Aviso>
        <Aviso tipo="erro" titulo="Não consegui consultar a base de dados" acao={<Botao estilo="tingido">Tentar de novo</Botao>}>
          O Databricks não respondeu a tempo.
        </Aviso>
      </div>

      <Secao titulo="Carregando">
        <div className="flex flex-col gap-3 p-4">
          <Esqueleto className="h-7 w-1/2" />
          <Esqueleto className="h-4 w-3/4" />
        </div>
      </Secao>
      <EsqueletoSecao linhas={3} />

      <Secao titulo="Estado vazio">
        <EstadoVazio icone={<Inbox />} titulo="Nenhuma consulta ainda">
          As análises feitas aparecem aqui, com o veredito de cada uma.
        </EstadoVazio>
      </Secao>

      <Secao titulo="Cores (mudam no modo escuro)">
        <ul className="grid grid-cols-2 gap-px bg-separador sm:grid-cols-3">
          {CORES.map(([variavel, nome]) => (
            <li key={variavel} className="flex items-center gap-3 bg-celula p-3">
              <span className="size-8 shrink-0 rounded-full border border-separador" style={{ background: `var(${variavel})` }} />
              <span className="min-w-0">
                <span className="block text-subtitulo text-rotulo">{nome}</span>
                <code className="block truncate text-legenda text-rotulo-2">{variavel}</code>
              </span>
            </li>
          ))}
        </ul>
      </Secao>

      <Secao titulo="Tipografia (escala do HIG)">
        <div className="flex flex-col gap-2 p-4">
          {TEXTOS.map(([classe, nome]) => (
            <p key={nome} className={`${classe} text-rotulo`}>
              {nome}
            </p>
          ))}
        </div>
      </Secao>

      <Secao titulo="Ícone com linha">
        <Linha icone={<Building2 aria-hidden className="size-5" />} rotulo="Instituição" detalhe="IF.data, trimestre mais recente" valor="S1" />
      </Secao>
    </div>
  );
}
