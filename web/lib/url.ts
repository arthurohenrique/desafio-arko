/**
 * A análise não aparece no endereço: a barra mostra só o domínio. O texto da consulta fica no estado
 * da entrada do histórico (history.state), que o navegador guarda por aba: Voltar, Avançar e
 * recarregar continuam reabrindo a análise, sem nada na URL.
 *
 * Para abrir uma análise a partir de outra tela (auditoria) ou de um link antigo, usa-se /?q=...;
 * a tela de análise lê a consulta, guarda no histórico e limpa o endereço na hora.
 */

/** Link que abre uma análise; a tela troca o endereço por "/" assim que lê a consulta. */
export function linkDaConsulta(texto: string): string {
  return `/?q=${encodeURIComponent(texto)}`;
}

/** Consulta da entrada atual do histórico ou, num link de entrada (/?q=...), do próprio endereço. */
export function consultaAtual(estado: unknown, search: string): string {
  const daEntrada = (estado as { consulta?: unknown } | null)?.consulta;
  if (typeof daEntrada === "string") return daEntrada.trim();
  return new URLSearchParams(search).get("q")?.trim() ?? "";
}
