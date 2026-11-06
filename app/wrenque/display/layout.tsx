import type { ReactNode } from "react";

import "./display.css";

/* Loads the presentation-only stylesheet for every route under `/wrenque/display`
   and nothing else, keeping the scoreboard styling out of the dashboard. */
export default function DisplayLayout({ children }: { children: ReactNode }) {
  return children;
}
