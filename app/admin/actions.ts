"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/app/wrenque/server/venue-access";
import { createSupabaseServiceClient } from "@/app/wrenque/server/admin-clients";
import { assertInvitationDeliveryConfigured, createInvitationToken, deliverInvitation, hashInvitationToken } from "@/app/wrenque/server/invitations";
import { createSupabaseServerClient } from "@/app/wrenque/server/supabase";
import { assertSameOriginServerAction } from "@/app/wrenque/server/request-security";
import { requireActiveAccount } from "@/app/wrenque/server/venue-access";
import { passwordPolicyError } from "@/app/wrenque/lib/password-policy";

function field(form: FormData, name: string) { return String(form.get(name) ?? "").trim(); }

export async function createVenueAction(form: FormData) {
  await assertSameOriginServerAction();
  const { supabase } = await requireSuperAdmin();
  const { error } = await supabase.rpc("admin_create_venue", { p_slug: field(form,"slug"), p_name: field(form,"name") });
  if (error) redirect(`/admin?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/admin");
}

export async function setVenueStatusAction(form: FormData) {
  await assertSameOriginServerAction();
  const { supabase } = await requireSuperAdmin();
  const { error } = await supabase.rpc("admin_set_venue_status", { p_venue_id: field(form,"venueId"), p_status: field(form,"status") });
  if (error) redirect(`/admin?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/admin");
}

export async function issueInvitationAction(form: FormData) {
  await assertSameOriginServerAction();
  const { supabase } = await requireSuperAdmin();
  try { assertInvitationDeliveryConfigured(); }
  catch { redirect(`/admin?error=${encodeURIComponent("Configure server-side invitation email before issuing a link.")}`); }
  const venueId = field(form,"venueId");
  const email = field(form,"email").toLowerCase();
  const reassignmentFrom = field(form,"reassignmentFrom") || null;
  const { token, verifier } = createInvitationToken();
  const { data: invitationId, error } = await supabase.rpc("admin_issue_venue_invitation", {
    p_venue_id: venueId, p_email: email, p_token_sha256: verifier, p_reassignment_from: reassignmentFrom,
  });
  if (error || !invitationId) redirect(`/admin?error=${encodeURIComponent(error?.message ?? "Could not issue invitation")}`);
  const { data: venue } = await supabase.from("venues").select("name").eq("id",venueId).single();
  try { await deliverInvitation(invitationId,email,venue?.name ?? "your venue",token); }
  catch { redirect(`/admin?error=${encodeURIComponent("Invitation was created but email delivery failed; resend it after configuring email.")}`); }
  revalidatePath("/admin");
}

export async function revokeInvitationAction(form: FormData) {
  await assertSameOriginServerAction();
  const { supabase } = await requireSuperAdmin();
  const { error } = await supabase.rpc("admin_revoke_venue_invitation", { p_invitation_id: field(form,"invitationId") });
  if (error) redirect(`/admin?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/admin");
}

export async function resendInvitationAction(form: FormData) {
  await assertSameOriginServerAction();
  const { supabase } = await requireSuperAdmin();
  try { assertInvitationDeliveryConfigured(); }
  catch { redirect(`/admin?error=${encodeURIComponent("Configure server-side invitation email before resending a link.")}`); }
  const invitationId = field(form,"invitationId");
  const { data: old, error: readError } = await supabase.from("venue_invitations")
    .select("venue_id,invited_email,primary_admin_reassignment_from,invitation_status").eq("id",invitationId).single();
  if (readError || !old) redirect("/admin?error=Invitation%20not%20found");
  if (old.invitation_status !== "pending") redirect("/admin?error=Only%20pending%20invitations%20can%20be%20resent");
  const { data: venue } = await supabase.from("venues").select("name").eq("id",old.venue_id).single();
  const { token, verifier } = createInvitationToken();
  const { data: newId, error } = await supabase.rpc("admin_issue_venue_invitation", {
    p_venue_id: old.venue_id, p_email: old.invited_email, p_token_sha256: verifier,
    p_reassignment_from: old.primary_admin_reassignment_from,
  });
  if (error || !newId) redirect(`/admin?error=${encodeURIComponent(error?.message ?? "Could not resend")}`);
  try { await deliverInvitation(newId,old.invited_email,venue?.name ?? "your venue",token); }
  catch { redirect("/admin?error=Previous%20link%20was%20invalidated%2C%20but%20email%20delivery%20failed"); }
  revalidatePath("/admin");
}

export async function acceptInvitationAction(form: FormData) {
  await assertSameOriginServerAction();
  const token = field(form,"token");
  const verifier = hashInvitationToken(token);
  if (!verifier) redirect("/invite?error=Invitation%20link%20is%20invalid");
  const admin = createSupabaseServiceClient();
  const { data, error: inspectError } = await admin.rpc("inspect_invitation", { p_token_sha256: verifier });
  const invitation = data?.[0];
  if (inspectError || !invitation?.is_valid) redirect("/invite?error=Invitation%20is%20invalid%2C%20expired%2C%20revoked%2C%20or%20venue%20unavailable");

  const supabase = await createSupabaseServerClient();
  const { data: authData } = await supabase.auth.getUser();
  let createdDuringAccept=false;
  if (!authData.user) {
    const password = String(form.get("password") ?? "");
    const passwordError = passwordPolicyError(password);
    if (passwordError) redirect(`/invite?token=${encodeURIComponent(token)}&error=${encodeURIComponent(passwordError === "too-short" ? "Password must be at least 15 characters" : passwordError === "too-long" ? "Password must be 72 bytes or less" : "Choose a password that is not commonly used")}`);
    const { error: createError } = await admin.auth.admin.createUser({
      email: invitation.invited_email, password, email_confirm: true,
    });
    if (createError && /already.*registered|already exists/i.test(createError.message)) {
      redirect(`/login?next=${encodeURIComponent(`/invite?token=${token}`)}`);
    }
    if (createError) {
      redirect(`/invite?token=${encodeURIComponent(token)}&error=Account%20could%20not%20be%20created`);
    }
    const { error: signInError } = await supabase.auth.signInWithPassword({ email: invitation.invited_email, password });
    if (signInError) redirect(`/invite?token=${encodeURIComponent(token)}&error=Account%20exists%3B%20sign%20in%20with%20its%20existing%20password`);
    createdDuringAccept=true;
  } else {
    await requireActiveAccount();
  }
  const { data: userData } = await supabase.auth.getUser();
  if (!userData.user || userData.user.email?.toLowerCase() !== invitation.invited_email) {
    redirect(`/invite?token=${encodeURIComponent(token)}&error=Sign%20in%20using%20the%20invited%20email`);
  }
  const { error } = await supabase.rpc("accept_venue_invitation", { p_token_sha256: verifier });
  if (error) redirect(`/invite?token=${encodeURIComponent(token)}&error=${encodeURIComponent(error.message)}`);
  if (createdDuringAccept) {
    await supabase.auth.signOut({scope:"local"});
    redirect("/login?accepted=1");
  }
  redirect("/venues?accepted=1");
}

export async function setAccountStatusAction(form: FormData) {
  await assertSameOriginServerAction();
  const { supabase } = await requireSuperAdmin();
  const { error } = await supabase.rpc("admin_set_account_status", {
    p_user_id: field(form,"userId"), p_status: field(form,"status"),
  });
  if (error) redirect(`/admin?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/admin");
}

export async function setMembershipStatusAction(form: FormData) {
  await assertSameOriginServerAction();
  const { supabase } = await requireSuperAdmin();
  const { error } = await supabase.rpc("admin_set_membership_status", {
    p_membership_id: field(form,"membershipId"), p_status: field(form,"status"),
  });
  if (error) redirect(`/admin?error=${encodeURIComponent(error.message)}`);
  revalidatePath("/admin");
}
