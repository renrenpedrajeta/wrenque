import type { Metadata } from "next";
import type { ReactNode } from "react";

import "./wrenque-theme.css";

export const metadata: Metadata = {
  title: "WrenQue — Open Play Session Manager",
  description:
    "A local, browser-based pickleball open-play session manager. Track courts, queues, and results — all data stays in your browser.",
};

export default function WrenQueLayout({ children }: { children: ReactNode }) {
  return children;
}