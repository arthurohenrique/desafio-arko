import type { Metadata, Viewport } from "next";

import { Casca } from "@/components/casca/Casca";

import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Recomendador de Ativos", template: "%s · Recomendador de Ativos" },
  description:
    "Analisa um ativo financeiro e aplica a filosofia de investimento da casa, com dados lidos do Databricks.",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f2f7" },
    { media: "(prefers-color-scheme: dark)", color: "#000000" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="pt-BR">
      <body>
        <Casca>{children}</Casca>
      </body>
    </html>
  );
}
