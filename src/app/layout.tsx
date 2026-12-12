import type { Metadata, Viewport } from "next";
import { t } from "@/i18n";
import { fontVariables } from "./fonts";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://hourseal.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: t.app.name,
  title: { default: t.app.titleDefault, template: `%s: ${t.app.name}` },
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

// light only (handoff §2): the security ground in the browser chrome too
export const viewport: Viewport = {
  colorScheme: "light",
  themeColor: "#EEF3F0",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${fontVariables} h-full`}>
      <body className="flex min-h-full flex-col">{children}</body>
    </html>
  );
}
