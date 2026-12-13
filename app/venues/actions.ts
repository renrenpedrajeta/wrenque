"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { requireVenueAdmin } from "@/app/wrenque/server/venue-access";
import { assertSameOriginServerAction } from "@/app/wrenque/server/request-security";
import { openVenueForAccount } from "@/app/venues/continue-access";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function selectVenueAction(form: FormData) {
  await assertSameOriginServerAction();
  const venueId = String(form.get("venueId") ?? "");
  if (!UUID_PATTERN.test(venueId)) redirect("/venues?error=choose-venue");
  return openVenueForAccount(venueId);
}

export async function acquireVenueControlAction(form: FormData) {
  await assertSameOriginServerAction();
  if (process.env.WRENQUE_CONTROLLER_ENFORCEMENT_ENABLED !== "true" || process.env.WRENQUE_SERVER_PERSISTENCE_ENABLED !== "true") {
    redirect("/venues?error=Controller%20and%20server%20persistence%20are%20not%20enabled");
  }
  const venueId = String(form.get("venueId") ?? "");
  const confirmTakeover = form.get("confirmTakeover") === "on";
  const cookieStore = await cookies();
  if (cookieStore.get("wq-selected-venue")?.value !== venueId) redirect("/venues?error=Select%20the%20venue%20again");
  let account;
  try { account = await requireVenueAdmin(venueId); }
  catch { redirect("/venues?error=Venue%20access%20could%20not%20be%20verified"); }
  const { data, error } = await account.supabase.rpc("acquire_venue_controller", {
    p_venue_id: venueId,
    p_confirm_takeover: confirmTakeover,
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

export async function renewVenueControlAction(venueId: string, generation: number) {
  await assertSameOriginServerAction();
  const cookieStore = await cookies();
  if (cookieStore.get("wq-selected-venue")?.value !== venueId) throw new Error("Venue context changed.");
  const account = await requireVenueAdmin(venueId);
  const { error } = await account.supabase.rpc("renew_venue_controller", {
    p_venue_id: venueId,
    p_generation: generation,
  });
  if (error) throw new Error("Control was transferred or expired.");
  return true;
}
