import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireVenueAdmin } from "@/app/wrenque/server/venue-access";
import MigrationPanel from "@/app/venue-data-migration/panel";

export const dynamic = "force-dynamic";

export default async function VenueDataMigrationPage() {
  const venueId = (await cookies()).get("wq-selected-venue")?.value;
  if (!venueId) redirect("/venues");
  let account;
  try { account = await requireVenueAdmin(venueId); }
  catch { redirect("/venues"); }
  const [stateResult, sessionsResult, legacyStateResult, legacyOpsResult] = await Promise.all([
    account.supabase.from("venue_operational_state").select("state_version,snapshot").eq("venue_id", venueId).maybeSingle(),
    account.supabase.from("venue_live_sessions").select("id", { count: "exact", head: true }).eq("venue_id", venueId),
    account.supabase.from("venue_live_state").select("live_session_id", { count: "exact", head: true }).eq("venue_id", venueId),
    account.supabase.from("venue_live_operations").select("operation_id", { count: "exact", head: true }).eq("venue_id", venueId),
  ]);
  if (stateResult.error || sessionsResult.error || legacyStateResult.error || legacyOpsResult.error) throw new Error("Venue state could not be inspected safely.");
  const { data } = stateResult;
  const serverSnapshot = data?.snapshot as { players?: unknown[]; sessions?: unknown[] } | undefined;
  const existingServerData = Boolean(data || sessionsResult.count || legacyStateResult.count || legacyOpsResult.count);
  return <main className="wq-admin">
    <header className="wq-admin-header"><div><p className="wq-admin-eyebrow">VENUE DATA</p><h1>Backup and migration</h1><p>Export and review existing browser data before importing it to the selected venue.</p></div><a href="/wrenque/settings">Back to Settings</a></header>
    <section className="wq-admin-card">
      <p>Server state: {data ? `version ${data.state_version}` : "empty"}. Legacy metadata: {sessionsResult.count ?? 0} sessions, {legacyStateResult.count ?? 0} saved session states, {legacyOpsResult.count ?? 0} operations. Existing records are never silently replaced; concurrent server changes cancel the import.</p>
      <MigrationPanel venueId={venueId} existingServerData={existingServerData} existingPlayerCount={serverSnapshot?.players?.length ?? 0} existingSessionCount={serverSnapshot?.sessions?.length ?? sessionsResult.count ?? 0}/>
    </section>
  </main>;
}
