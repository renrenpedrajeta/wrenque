import "server-only";

import {
  BackendAuthorizationError,
  createSupabaseServerClient,
} from "@/app/wrenque/server/supabase";
import { isVenueAdminMembership } from "@/app/wrenque/server/authorization-policy";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function requireActiveAccount() {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) {
    throw new BackendAuthorizationError("Authentication is required.", 401);
  }

  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("account_status, is_super_admin")
    .eq("user_id", data.user.id)
    .maybeSingle();
  if (profileError) {
    throw new BackendAuthorizationError("Account authorization could not be verified.", 503);
  }
  if (!profile || profile.account_status !== "active") {
    throw new BackendAuthorizationError("This account is not active.", 403);
  }

  const { data: claimsResult, error: claimsError } = await supabase.auth.getClaims();
  const claims = claimsResult?.claims as Record<string, unknown> | undefined;
  const sessionId = typeof claims?.session_id === "string" ? claims.session_id : "";
  if (claimsError || !UUID_PATTERN.test(sessionId) || claims?.sub !== data.user.id) {
    throw new BackendAuthorizationError("A verified sign-in session is required.", 401);
  }
  const { data: appSession, error: sessionError } = await supabase
    .from("user_sessions")
    .select("provider_session_id,trusted_device_id")
    .eq("provider_session_id",sessionId)
    .eq("user_id",data.user.id)
    .is("revoked_at",null)
    .gt("expires_at",new Date().toISOString())
    .maybeSingle();
  if (sessionError) throw new BackendAuthorizationError("Session authorization could not be verified.",503);
  if (!appSession) throw new BackendAuthorizationError("Verify this device before continuing.",403);
  if (appSession.trusted_device_id) {
    const { data: trustedDevice,error: deviceError }=await supabase.from("trusted_devices")
      .select("id").eq("id",appSession.trusted_device_id).eq("user_id",data.user.id)
      .is("revoked_at",null).gt("expires_at",new Date().toISOString()).maybeSingle();
    if (deviceError) throw new BackendAuthorizationError("Device authorization could not be verified.",503);
    if (!trustedDevice) throw new BackendAuthorizationError("This device is no longer trusted.",403);
  }

  return {
    supabase,
    userId: data.user.id,
    email: data.user.email ?? null,
    isSuperAdmin: profile.is_super_admin === true,
  };
}

/** A client-supplied venue ID never grants access by itself. This method checks
 * a verified user and an active Venue Admin membership for that exact venue;
 * PostgreSQL RLS independently enforces the same tenant boundary. */
export async function requireVenueAdmin(requestedVenueId: string) {
  const account = await requireActiveAccount();
  if (!UUID_PATTERN.test(requestedVenueId)) {
    throw new BackendAuthorizationError("Venue access is not authorized.", 403);
  }

  const { data: membership, error } = await account.supabase
    .from("venue_memberships")
    .select("user_id, venue_id, role, membership_status")
    .eq("user_id", account.userId)
    .eq("venue_id", requestedVenueId)
    .eq("role", "venue_admin")
    .eq("membership_status", "active")
    .maybeSingle();
  if (error) {
    throw new BackendAuthorizationError("Venue authorization could not be verified.", 503);
  }
  if (!isVenueAdminMembership(membership, account.userId, requestedVenueId)) {
    throw new BackendAuthorizationError("Venue access is not authorized.", 403);
  }
  const { data: venue, error: venueError } = await account.supabase
    .from("venues")
    .select("venue_status")
    .eq("id", requestedVenueId)
    .maybeSingle();
  if (venueError) {
    throw new BackendAuthorizationError("Venue status could not be verified.", 503);
  }
  if (!venue || venue.venue_status !== "active") {
    throw new BackendAuthorizationError("This venue is not active.", 403);
  }
  return { ...account, venueId: requestedVenueId };
}

export async function requireSuperAdmin() {
  const account = await requireActiveAccount();
  if (!account.isSuperAdmin) {
    throw new BackendAuthorizationError("Platform administrator access is required.", 403);
  }
  return account;
}
