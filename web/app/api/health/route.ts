// Verificação simples de que a aplicação está no ar.
// Não consulta o Databricks: isso entra na Fase 4 (rota de warm-up).
export async function GET() {
  return Response.json({ status: "ok", app: "recomendador-de-ativos" });
}
