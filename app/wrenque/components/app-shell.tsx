"use client";

import type { ReactNode } from "react";

import "../organizer.css";
import Sidebar from "@/app/wrenque/components/sidebar";

export default function AppShell({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`wq-root wq-organizer ${className}`}>
      <div className="flex min-h-dvh">
        <Sidebar />
        <div className="min-w-0 flex-1">
          <div
            id="live-session"
            className="mx-auto w-full max-w-[1180px] space-y-6 px-5 py-6 sm:px-6 lg:px-10 lg:py-8"
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
