"use client";

import { useEffect, useState } from "react";

/* One shared one-second clock for the live Waiting Time displays. Passing
   `active: false` leaves the interval unstarted, so surfaces with nothing to
   time (an empty queue, a list without a queued player) never re-render every
   second. Callers should keep a single instance per surface to avoid stacking
   duplicate intervals. */
export function useNow(active: boolean): number {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!active) return;
    const handle = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(handle);
  }, [active]);

  return now;
}
