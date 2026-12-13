import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireActiveAccount, requireVenueAdmin } from "@/app/wrenque/server/venue-access";
import { secureHttpOnlyCookie } from "@/app/wrenque/server/request-security";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CONTROL_ENABLED = process.env.WRENQUE_CONTROLLER_ENFORCEMENT_ENABLED === "true" &&
  process.env.WRENQUE_SERVER_PERSISTENCE_ENABLED === "true" &&
  process.env.NEXT_PUBLIC_WRENQUE_SERVER_PERSISTENCE === "enabled";

export async function openVenueForAccount(venueId: string): Promise<never> {
  if (!UUID_PATTERN.test(venueId)) redirect("/venues?error=choose-venue");
  let account;
  try {
    account = await requireVenueAdmin(venueId);
  } catch {
    redirect("/venues?error=venue-access");
  }

  const cookieStore = await cookies();
  cookieStore.set("wq-selected-venue", venueId, { ...secureHttpOnlyCookie, maxAge: 60 * 60 * 24 * 30 });
  // This browser-readable value only namespaces local operational data. Server
  // permissions continue to rely on the HttpOnly cookie and verified membership.
  cookieStore.set("wq-storage-scope", venueId, {
    httpOnly: false,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });

  if (!CONTROL_ENABLED) redirect("/wrenque");

  const { data, error } = await account.supabase.rpc("acquire_venue_controller", {
    p_venue_id: venueId,
    p_confirm_takeover: false,
  });
  if (error) redirect(`/venues/control?venueId=${encodeURIComponent(venueId)}&error=control-unavailable`);
  if (data?.status === "takeover_confirmation_required") {
    redirect(`/venues/control?venueId=${encodeURIComponent(venueId)}&takeover=required`);
  }
  if (data?.status !== "owned" || !Number.isSafeInteger(Number(data?.generation))) {
    redirect(`/venues/control?venueId=${encodeURIComponent(venueId)}&error=control-unavailable`);
  }
  redirect("/wrenque");
}

/** Route a verified account to its next safe destination. Venue control is
 * acquired here only after device verification and an exact active membership
 * check; selecting or remembering an account never transfers control. */
export async function continueAfterAuthentication(nextPath: string): Promise<never> {
  if (nextPath.startsWith("/invite?token=")) redirect(nextPath);
  if (nextPath === "/venues") redirect("/venues");

  const account = await requireActiveAccount();
  const { data: memberships, error } = await account.supabase
    .from("venue_memberships")
    .select("venue_id, venues(id,name,slug,venue_status)")
    .eq("user_id", account.userId)
    .eq("role", "venue_admin")
    .eq("membership_status", "active");
  if (error) redirect("/venues?error=venue-list");

  const venues = (memberships ?? []).flatMap((membership) => {
    const venue = Array.isArray(membership.venues) ? membership.venues[0] : membership.venues;
    return venue && venue.venue_status === "active" ? [venue] : [];
  });
  if (venues.length === 0) redirect("/venues?error=no-active-venues");
  if (venues.length > 1) redirect("/venues");
  return openVenueForAccount(venues[0]!.id);
}
