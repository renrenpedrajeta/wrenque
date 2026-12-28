import WrenQueLogo from "@/app/wrenque/components/wrenque-logo";
import { redirect } from "next/navigation";
import { requireActiveAccount } from "@/app/wrenque/server/venue-access";
import { logoutAction } from "@/app/auth/actions";
import { selectVenueAction } from "@/app/venues/actions";
import { ActionSubmitButton } from "@/app/venues/action-submit-button";

export const dynamic = "force-dynamic";

export default async function VenuesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  let account;
  try { account = await requireActiveAccount(); }
  catch { redirect("/login"); }
  const [{ data: memberships, error }, params] = await Promise.all([
    account.supabase.from("venue_memberships")
      .select("venue_id, venues(id,name,slug,venue_status)")
      .eq("user_id", account.userId).eq("role", "venue_admin").eq("membership_status", "active"),
    searchParams,
  ]);
  if (error) throw new Error("Venue memberships could not be loaded.");
  const venues = (memberships ?? []).flatMap((membership) => {
    const venue = Array.isArray(membership.venues) ? membership.venues[0] : membership.venues;
    return venue && venue.venue_status === "active" ? [venue] : [];
  });
  const errors: Record<string, string> = {
    "choose-venue": "Choose an available venue to continue.",
    "venue-access": "We couldn’t verify access to that venue. Choose an assigned venue or contact your Wrenque administrator.",
    "venue-list": "Your venues couldn’t be loaded. Please try again.",
    "no-active-venues": "You don’t have access to an active venue yet. Contact your Wrenque administrator.",
  };
  return <main className="wq-auth"><section className="wq-auth-card">
    <p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /></p><h1>Select a venue</h1>
    <p>Choose a venue to manage.</p>
    {params.error && <p role="alert" className="wq-admin-error">{errors[params.error] ?? "We couldn’t continue. Please try again or contact your Wrenque administrator."}</p>}
    {venues.length ? <div className="wq-auth-form">{venues.map((venue) => <form action={selectVenueAction} key={venue.id}>
      <input type="hidden" name="venueId" value={venue.id} />
      <ActionSubmitButton pendingLabel="Opening Wrenque…">{venue.name}</ActionSubmitButton>
    </form>)}</div> : <p>You don’t have access to an active venue yet. Contact your Wrenque administrator.</p>}
    <a href="/account/security">Account security and devices</a>
    {account.isSuperAdmin && <a href="/admin">Platform administration</a>}
    <form action={logoutAction}><button type="submit">Sign out</button></form>
  </section></main>;
}
