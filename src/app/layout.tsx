import { appPath } from "@/lib/app-path";
import type { Metadata, Viewport } from "next";
import { Instrument_Serif } from "next/font/google";
import { SpeedInsights } from "@vercel/speed-insights/next";
import "./globals.css";
import AppShell from "./AppShell";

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
  themeColor: "#243b8f",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={instrumentSerif.variable}>
      <body>
        <AppShell>{children}</AppShell>
        <SpeedInsights />
      </body>
    </html>
  );
}
