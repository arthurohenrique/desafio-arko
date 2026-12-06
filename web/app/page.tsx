// Página provisória da Fase 0: só confirma que o deploy está no ar.
// A tela de análise entra na Fase 6.
export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-3 px-4 text-center">
      <h1 className="text-3xl font-semibold tracking-tight">
        Recomendador de Ativos
      </h1>
      <p className="max-w-md text-base text-zinc-600 dark:text-zinc-400">
        Em construção. A análise de ativos ainda não está disponível.
      </p>
    </main>
  );
}
