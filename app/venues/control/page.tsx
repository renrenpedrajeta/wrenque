import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireVenueAdmin } from "@/app/wrenque/server/venue-access";
import { ControllerPanel } from "@/app/venues/controller-panel";

export const dynamic = "force-dynamic";

export default async function VenueControlPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  if (process.env.WRENQUE_CONTROLLER_ENFORCEMENT_ENABLED !== "true" || process.env.WRENQUE_SERVER_PERSISTENCE_ENABLED !== "true") redirect("/venues");
  const params = await searchParams;
  const venueId = params.venueId ?? "";
  const cookieStore = await cookies();
  if (!venueId || cookieStore.get("wq-selected-venue")?.value !== venueId) redirect("/venues");
  let account;
  try { account = await requireVenueAdmin(venueId); }
  catch { redirect("/venues"); }
  const [{ data: venue }, { data: status, error }] = await Promise.all([
    account.supabase.from("venues").select("name").eq("id", venueId).maybeSingle(),
    account.supabase.rpc("venue_controller_status", { p_venue_id: venueId }),
  ]);
  if (error || !venue) throw new Error("Venue controller status could not be verified. Apply the controller migration before continuing.");
  const normalized = status?.status === "disabled" ? "disabled" : status?.status === "owned" ? "owned" : status?.status === "controlled_elsewhere" ? "controlled_elsewhere" : "available";
  return <ControllerPanel venueId={venueId} venueName={venue.name} status={normalized}
    error={params.error} />;
}
