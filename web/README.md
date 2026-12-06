# web

Aplicação Next.js do Recomendador de Ativos. Visão geral, arquitetura e decisões estão no [README da raiz](../README.md).

## Rodar localmente

```bash
pnpm install
cp .env.example .env.local   # preencha as variáveis
pnpm dev
```

Abra http://localhost:3000. A rota `GET /api/health` responde `{"status":"ok"}` quando a aplicação está no ar.

## Scripts

- `pnpm dev`: servidor de desenvolvimento.
- `pnpm build`: build de produção.
- `pnpm lint`: ESLint.
