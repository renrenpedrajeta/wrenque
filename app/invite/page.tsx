import WrenQueLogo from "@/app/wrenque/components/wrenque-logo";
import Link from "next/link";
import { createSupabaseServiceClient } from "@/app/wrenque/server/admin-clients";
import { hashInvitationToken } from "@/app/wrenque/server/invitations";
import { acceptInvitationAction } from "@/app/admin/actions";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { referrer: "no-referrer", robots: { index: false, follow: false } };

export default async function InvitePage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  const params=await searchParams; const token=params.token??""; const verifier=hashInvitationToken(token);
  let invitation: {invited_email:string;venue_name:string;is_valid:boolean}|undefined;
  if(verifier){const admin=createSupabaseServiceClient();const {data}=await admin.rpc("inspect_invitation",{p_token_sha256:verifier});invitation=data?.[0];}
  return <main className="wq-auth"><section className="wq-auth-card"><p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /> · INVITATION</p><h1>Accept invitation</h1>{params.error&&<p role="alert" className="wq-admin-error">{params.error}</p>}{!invitation?.is_valid?<><p>This invitation is invalid, expired, revoked, or its venue is unavailable.</p><Link href="/login">Sign in</Link></>:<><p>You are invited to manage <strong>{invitation.venue_name}</strong> as its Venue Admin. Invitation for {invitation.invited_email} expires in 48 hours and can be used once.</p><form action={acceptInvitationAction} className="wq-auth-form"><input type="hidden" name="token" value={token}/><label>Password{` `}<span className="wq-auth-hint">New account: choose 15–72 bytes. Existing account: sign in first, then reopen this link.</span><input type="password" name="password" minLength={15} maxLength={72} autoComplete="new-password"/></label><button>Continue and accept</button></form><p className="wq-auth-small">If you already have a Wrenque account, use its existing password. No second account will be created.</p><Link href={`/login?next=${encodeURIComponent(`/invite?token=${token}`)}`}>I already have an account — sign in</Link></>}</section></main>;
}
