import "server-only";

import { createSupabaseServiceClient, isLocalEmailTestingEnabled, sendInvitationEmail } from "@/app/wrenque/server/admin-clients";
export { createInvitationToken, hashInvitationToken } from "@/app/wrenque/lib/invitation-token";

export function assertInvitationDeliveryConfigured() {
  const appUrl = process.env.APP_BASE_URL?.trim();
  const emailConfigured = isLocalEmailTestingEnabled() || (process.env.RESEND_API_KEY?.trim() && process.env.INVITATION_FROM_EMAIL?.trim());
  if (!appUrl || !emailConfigured || !process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) {
    throw new Error("Invitation delivery is not configured.");
  }
  let parsedBase: URL;
  try { parsedBase = new URL(appUrl); } catch { throw new Error("APP_BASE_URL is invalid."); }
  if (parsedBase.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(parsedBase.hostname)) {
    throw new Error("APP_BASE_URL must use HTTPS outside local development.");
  }
  return parsedBase;
}

export async function deliverInvitation(invitationId: string, email: string, venueName: string, token: string) {
  const parsedBase = assertInvitationDeliveryConfigured();
  const admin = createSupabaseServiceClient();
  try {
    await sendInvitationEmail(email, `${parsedBase.toString().replace(/\/$/, "")}/invite?token=${encodeURIComponent(token)}`, venueName);
    const { error } = await admin.rpc("set_invitation_delivery_status", {
      p_invitation_id: invitationId,
      p_status: "sent",
    });
    if (error) throw error;
  } catch (error) {
    await admin.rpc("set_invitation_delivery_status", { p_invitation_id: invitationId, p_status: "failed" });
    throw error;
  }
}

