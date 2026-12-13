"use client";

import { DownloadIcon } from "@/app/wrenque/components/icons";
import { getServerOperationalMode } from "@/app/wrenque/lib/store";

export default function SessionNotice() {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-xl border border-[#d9d6ee] bg-[#efecfd] px-4 py-3">
      <div className="flex items-start gap-3">
        <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-wq-green" />
        <p className="text-sm leading-relaxed text-[#3d3558]">
          <span className="font-semibold text-[#2a2340]">Session is active.</span>{" "}
          Players are in the queue and courts. {getServerOperationalMode()
            ? "Operational data is saved to the selected venue."
            : "All data is saved locally in your browser."}
        </p>
      </div>
      <button type="button" className="wq-btn wq-btn-soft">
        <DownloadIcon className="h-4 w-4" />
        Export backup
      </button>
    </div>
  );
}
