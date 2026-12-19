import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Providers } from "@/components/Providers";
import "./globals.css";

const SITE_ORIGIN = (
  process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://alize.network"
).replace(/\/+$/, "");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_ORIGIN),
  title: "Alize Chain — DApp & Adhésion",
  description:
    "Application Alize Chain (ALZE) : compte abstrait, adhésion territoriale, parrainage et carte membre IRC/ICE.",
  openGraph: {
    siteName: "Alize Chain",
    locale: "fr_FR",
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#ffffff",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="fr" suppressHydrationWarning>
      <body className="min-h-dvh bg-neutral-100 text-neutral-950 antialiased transition-colors duration-200 dark:bg-neutral-950 dark:text-neutral-50">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
