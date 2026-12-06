import { appPath } from "@/lib/app-path";
import type { Metadata, Viewport } from "next";
import { Instrument_Serif } from "next/font/google";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";
import AppShell from "./AppShell";
import { THEME_COLOR, THEME_INIT_SCRIPT } from "@/lib/theme";

/* Scoped to balance amounts only (--font-display). UI text stays on the
   system stack so iOS resolves it to SF Pro. */
const instrumentSerif = Instrument_Serif({
  weight: "400",
  subsets: ["latin"],
  variable: "--font-instrument-serif",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ProjectOwl — Split receipts with friends",
  description: "Scan, split, and settle receipts with friends — effortlessly.",
  manifest: appPath("/manifest.json"),
  icons: {
    icon: [
      { url: appPath("/icons/icon-192.png"), sizes: "192x192", type: "image/png" },
      { url: appPath("/icons/icon-512.png"), sizes: "512x512", type: "image/png" },
    ],
    apple: appPath("/icons/apple-touch-icon.png"),
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "ProjectOwl",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // suppressHydrationWarning: the head script sets data-theme on <html>
    // before React hydrates, so the attribute differs from the server render.
    <html lang="en" className={instrumentSerif.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <AppShell>{children}</AppShell>
        <SpeedInsights />
      </body>
    </html>
  );
}
