import { redirect } from "next/navigation";

/* ==========================================================================
   /

   The app lives at its own route, `/wrenque`. This standalone project has no
   landing page of its own, so the root simply sends the visitor to the app.
   ========================================================================== */
export default function Home() {
  redirect("/wrenque");
}