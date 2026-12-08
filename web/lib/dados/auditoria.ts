/**
 * Auditoria das consultas no Supabase: o texto digitado, o que foi identificado e o veredito.
 *
 * Só guarda o que a aplicação produziu (ver docs/decisoes.md, D-001). Nenhum dado de ativo vindo do
 * Databricks é copiado para cá. Sem as variáveis do Supabase, a auditoria é desligada sem erro.
 */

import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export interface RegistroConsulta {
  texto: string;
  classe: string | null;
  ativo_id: string | null;
  ativo_nome: string | null;
  veredito: string | null;
  objetivo: string | null;
  regras_decisivas: string[];
  duracao_ms: number;
  erro: string | null;
  usuario_id?: string | null;
}

let cliente: SupabaseClient | null | undefined;

function supabase(): SupabaseClient | null {
  if (cliente !== undefined) return cliente;
  // Só o servidor usa: sem o prefixo NEXT_PUBLIC_, a URL não vai para o navegador. O nome antigo
  // continua aceito para quem já tinha configurado.
  const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const chave = process.env.SUPABASE_SECRET_KEY;
  cliente = url && chave ? createClient(url, chave, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
  if (!cliente) console.warn("Auditoria desligada: defina SUPABASE_URL e SUPABASE_SECRET_KEY.");
  return cliente;
}

/** Grava a consulta. Uma falha aqui nunca derruba a análise: só fica no log. */
export async function registrarConsulta(registro: RegistroConsulta): Promise<boolean> {
  const db = supabase();
  if (!db) return false;
  const { error } = await db.from("consultas").insert(registro);
  if (error) {
    console.error("Falha ao gravar a auditoria:", error.message);
    return false;
  }
  return true;
}

export async function ultimasConsultas(limite = 100) {
  const db = supabase();
  if (!db) return null;
  const { data, error } = await db
    .from("consultas")
    .select("id, criado_em, texto, classe, ativo_id, ativo_nome, veredito, objetivo, regras_decisivas, duracao_ms, erro")
    .order("criado_em", { ascending: false })
    .limit(limite);
  if (error) throw new Error(`Falha ao ler a auditoria: ${error.message}`);
  return data;
}
