"use client";

import { useEffect, useState } from "react";
import { renewVenueControlAction } from "@/app/venues/actions";

export function ControllerLeaseGuard({ venueId, generation, children }: {
  venueId: string;
  generation: number;
  children: React.ReactNode;
}) {
  const [transferred, setTransferred] = useState(false);
  useEffect(() => {
    let stopped = false;
    const renew = async () => {
      try { await renewVenueControlAction(venueId, generation); }
      catch { if (!stopped) setTransferred(true); }
    };
    void renew();
    const timer = window.setInterval(() => void renew(), 15_000);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [venueId, generation]);

  return <>
    {children}
    {transferred ? <div role="alertdialog" aria-modal="true" aria-labelledby="control-transferred-title"
      className="fixed inset-0 z-[9999] grid place-items-center bg-[#10162b]/80 p-5 text-center text-white">
      <section className="max-w-lg rounded-2xl bg-white p-7 text-wq-ink shadow-2xl">
        <h1 id="control-transferred-title" className="text-xl font-bold">Control Transferred</h1>
        <p className="mt-3">Another device now controls this venue. Editing is blocked here. Any unsaved local changes were not sent to the server.</p>
        <a className="wq-btn wq-btn-primary mt-5 inline-flex" href="/venues">Return to venue selection</a>
      </section>
    </div> : null}
  </>;
}
