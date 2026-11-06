import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import type { ReactNode } from "react";

import "./globals.css";

/* ==========================================================================
   ROOT LAYOUT

   Standalone shell for WrenQue. The app brings its own dashboard surface and
   design system (scoped to `.wq-root`), so this layout does as little as
   possible: it loads the two Geist faces (the app's CSS reads
   `--font-geist-sans` / `--font-geist-mono`, with fallbacks), imports the
   global stylesheet, and renders the route. No nav, no footer, no page
   container — the app's own shell owns the screen.
   ========================================================================== */

const geistSans = Geist({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-geist-sans",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-geist-mono",
});

export const metadata: Metadata = {
  title: "WrenQue — Open Play Session Manager",
  description:
    "A local, browser-based pickleball open-play session manager. Track courts, queues, and results — all data stays in your browser.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable}`}
    >
      <body>{children}</body>
    </html>
  );
}