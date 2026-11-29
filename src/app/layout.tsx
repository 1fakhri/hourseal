import type { Metadata, Viewport } from "next";
import { GeistSans } from "geist/font/sans";
import { GeistMono } from "geist/font/mono";
import { t } from "@/i18n";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://goldenhour-help.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: t.app.name,
  title: { default: t.app.titleDefault, template: `%s · ${t.app.name}` },
  description: t.app.description,
  openGraph: {
    type: "website",
    siteName: t.app.name,
    title: t.app.titleDefault,
    description: t.app.description,
    url: "/",
    locale: "en",
  },
  twitter: { card: "summary", title: t.app.titleDefault, description: t.app.description },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FAF8F5" },
    { media: "(prefers-color-scheme: dark)", color: "#141210" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${GeistSans.variable} ${GeistMono.variable} h-full`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
