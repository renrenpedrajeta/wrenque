import type { Metadata } from "next";
import type { ReactNode } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireVenueAdmin } from "@/app/wrenque/server/venue-access";
import { BackendAuthorizationError } from "@/app/wrenque/server/supabase";
import { ControllerLeaseGuard } from "@/app/wrenque/controller-lease-guard";
import { readVenueOperationalState } from "@/app/wrenque/server/operational-state";
import { OperationalPersistenceProvider } from "@/app/wrenque/operational-persistence-provider";

import "./wrenque-theme.css";

export const metadata: Metadata = {
  title: "WrenQue — Open Play Session Manager",
  description:
    "A pickleball open-play session manager for venue courts, queues, and match results.",
};

export default async function WrenQueLayout({ children }: { children: ReactNode }) {
  const controllerConfigured = process.env.WRENQUE_CONTROLLER_ENFORCEMENT_ENABLED === "true";
  const persistenceConfigured = process.env.WRENQUE_SERVER_PERSISTENCE_ENABLED === "true";
  const publicPersistenceGate = process.env.NEXT_PUBLIC_WRENQUE_SERVER_PERSISTENCE === "enabled";
  const anyPersistenceGate = controllerConfigured || persistenceConfigured || publicPersistenceGate;
  if (controllerConfigured !== persistenceConfigured || controllerConfigured !== publicPersistenceGate) {
    throw new Error("Server persistence and controller enforcement release gates must all have matching enabled states.");
  }
  if (anyPersistenceGate && !process.env.SUPABASE_URL) {
    throw new Error("Server persistence gates are enabled but the Supabase backend is not configured.");
  }
  // Preserve the local-only development workflow when no backend is configured.
  if (process.env.NODE_ENV === "development" && !process.env.SUPABASE_URL) return children;
  const cookieStore = await cookies();
  const venueId = cookieStore.get("wq-selected-venue")?.value ?? "";
  const localScope = cookieStore.get("wq-storage-scope")?.value ?? "";
  if (!venueId || localScope !== venueId) redirect("/venues");
  let account;
  try { account = await requireVenueAdmin(venueId); }
  catch (error) {
    if (error instanceof BackendAuthorizationError && error.status === 401) redirect("/login");
    redirect("/venues");
  }
  const controllerGate = controllerConfigured && persistenceConfigured;
  if (controllerGate) {
    const { data: controller, error: controllerError } = await account.supabase.rpc("venue_controller_status", { p_venue_id: venueId });
    if (controllerError) throw new Error("Venue control status could not be verified. Apply the controller migration before opening Wrenque.");
    if (controller?.status !== "owned" || !Number.isSafeInteger(Number(controller?.generation))) {
      redirect(`/venues/control?venueId=${encodeURIComponent(venueId)}`);
    }
    const { data: venue, error: venueError } = await account.supabase.from("venues").select("name").eq("id", venueId).maybeSingle();
    if (venueError || !venue?.name) throw new Error("Selected venue identity could not be verified.");
    const operationalState = await readVenueOperationalState(venueId);
    return <OperationalPersistenceProvider actorId={account.userId} venueId={venueId} venueName={venue.name}
      snapshot={operationalState.snapshot} version={operationalState.version} controllerGeneration={Number(controller.generation)}>
      <ControllerLeaseGuard venueId={venueId} generation={Number(controller.generation)}>
        {children}
      </ControllerLeaseGuard>
    </OperationalPersistenceProvider>;
  }
  return children;
}
