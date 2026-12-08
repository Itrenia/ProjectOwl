import { appPath } from "@/lib/app-path";
import type { Metadata, Viewport } from "next";
import { Cairo } from "next/font/google";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";
import AppShell from "./AppShell";
import { THEME_COLOR, THEME_INIT_SCRIPT } from "@/lib/theme";

/* Cairo is the face of the Penpot design, for UI text and amounts alike. */
const cairo = Cairo({
  weight: ["400", "500", "600", "700"],
  subsets: ["latin"],
  variable: "--font-cairo",
  display: "swap",
});

export const metadata: Metadata = {
  title: "ItreSplit — Split receipts with friends",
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
    title: "ItreSplit",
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
    <html lang="en" className={cairo.variable} suppressHydrationWarning>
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
