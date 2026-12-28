import WrenQueLogo from "@/app/wrenque/components/wrenque-logo";
import { redirect } from "next/navigation";
import { requireSuperAdmin } from "@/app/wrenque/server/venue-access";
import { logoutAction } from "@/app/auth/actions";
import {
  createVenueAction, issueInvitationAction, resendInvitationAction,
  revokeInvitationAction, setAccountStatusAction, setMembershipStatusAction, setVenueStatusAction,
} from "@/app/admin/actions";

export const dynamic = "force-dynamic";

type VenueRow = { id: string; name: string; slug: string; venue_status: string; created_at: string };
type InvitationRow = { id: string; venue_id: string; invited_email: string; invitation_status: string; delivery_status: string; expires_at: string; created_at: string };
type ProfileRow = { user_id: string; email: string | null; display_name: string | null; account_status: string; is_super_admin: boolean; created_at: string };
type MembershipRow = { id: string; venue_id: string; user_id: string; role: string; membership_status: string };

export default async function AdminPage({ searchParams }: { searchParams: Promise<Record<string,string|undefined>> }) {
  let account;
  try { account = await requireSuperAdmin(); }
  catch { redirect("/login?next=%2Fadmin"); }
  const [{ data: venues },{ data: invitations },{ data: profiles },{ data: memberships },params] = await Promise.all([
    account.supabase.from("venues").select("id,name,slug,venue_status,created_at").order("created_at",{ascending:false}),
    account.supabase.from("venue_invitations").select("id,venue_id,invited_email,invitation_status,delivery_status,expires_at,created_at").order("created_at",{ascending:false}),
    account.supabase.from("profiles").select("user_id,email,display_name,account_status,is_super_admin,created_at").order("created_at",{ascending:false}),
    account.supabase.from("venue_memberships").select("id,venue_id,user_id,role,membership_status").order("created_at",{ascending:false}),
    searchParams,
  ]);
  if (!venues || !invitations || !profiles || !memberships) throw new Error("Admin data could not be loaded safely.");
  const venueRows = venues as VenueRow[];
  const invitationRows = invitations as InvitationRow[];
  const profileRows = profiles as ProfileRow[];
  const membershipRows = memberships as MembershipRow[];
  const venueById = new Map<string,VenueRow>(venueRows.map(v=>[v.id,v]));
  const profileById = new Map<string,ProfileRow>(profileRows.map(p=>[p.user_id,p]));
  const primaryAdminByVenue = new Map<string,MembershipRow>(membershipRows
    .filter(m=>m.role==="venue_admin"&&m.membership_status==="active").map(m=>[m.venue_id,m]));
  return <main className="wq-admin">
    <header className="wq-admin-header"><div><p className="wq-admin-eyebrow"><WrenQueLogo className="inline-block h-auto w-32 align-middle" /> · PLATFORM</p><h1>Administration</h1><p>Manage venues, accounts, and venue invitations.</p></div><form action={logoutAction}><button className="wq-admin-secondary">Sign out</button></form></header>
    {params.error&&<p role="alert" className="wq-admin-error">{params.error}</p>}
    {params.accepted&&<p role="status" className="wq-admin-success">Venue membership accepted.</p>}
    <nav className="wq-admin-tabs" aria-label="Administration sections"><a href="#venues">Venues</a><a href="#users">Users</a><a href="#invitations">Invitations</a></nav>
    <section id="venues" className="wq-admin-card"><div className="wq-admin-section-title"><div><h2>Venues</h2><p>Create venues and manage their access status.</p></div></div>
      <form action={createVenueAction} className="wq-admin-form wq-admin-form-venue"><label>Venue name<input name="name" required maxLength={120}/></label><label>URL slug<input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*"/></label><button>Create venue</button></form>
      <div className="wq-admin-list">{venueRows.map(v=><article className="wq-admin-row" key={v.id}><div><strong>{v.name}</strong><span>{v.slug} · {v.venue_status}</span></div><form action={setVenueStatusAction}><input type="hidden" name="venueId" value={v.id}/><select name="status" defaultValue={v.venue_status}><option value="active">Active</option><option value="suspended">Suspended</option><option value="closed">Closed</option></select><button className="wq-admin-secondary">Save</button></form></article>)}</div>
    </section>
    <section id="users" className="wq-admin-card"><h2>Users</h2><p>Accounts are created only after accepting a valid invitation. Staff remains inactive in V1.</p><div className="wq-admin-list">{profileRows.map(p=><article className="wq-admin-row" key={p.user_id}><div><strong>{p.display_name||p.email||p.user_id}</strong><span>{p.email} · {p.account_status}{p.is_super_admin?" · Super Admin":""}</span></div><div className="wq-admin-actions">{!p.is_super_admin&&(p.account_status==="active"||p.account_status==="suspended")&&<form action={setAccountStatusAction}><input type="hidden" name="userId" value={p.user_id}/><input type="hidden" name="status" value={p.account_status==="active"?"suspended":"active"}/><button className="wq-admin-secondary">{p.account_status==="active"?"Suspend account":"Reactivate account"}</button></form>}{membershipRows.filter(m=>m.user_id===p.user_id).map(m=><div key={m.id} className="wq-admin-membership-action"><span>{venueById.get(m.venue_id)?.name??"Venue"}: {m.role.replace("_"," ")} ({m.membership_status})</span>{m.role==="venue_admin"&&m.membership_status==="active"?<small>Reassign the primary admin before changing this access.</small>:<form action={setMembershipStatusAction}><input type="hidden" name="membershipId" value={m.id}/><select name="status" defaultValue={m.membership_status} aria-label={`Access status at ${venueById.get(m.venue_id)?.name}`}><option value="active" disabled={m.role==="staff"}>Active</option><option value="suspended">Suspended</option><option value="revoked">Revoked</option></select><button className="wq-admin-secondary">Save</button></form>}</div>)}</div></article>)}</div></section>
    <section id="invitations" className="wq-admin-card"><h2>Invitations</h2><p>Venue Admin invitations expire after 48 hours. Resending invalidates the previous link.</p>
      {venueRows.filter(v=>v.venue_status==="active").map(v=><form action={issueInvitationAction} className="wq-admin-form wq-admin-form-invite" key={v.id}><input type="hidden" name="venueId" value={v.id}/><strong>{v.name}</strong><label>Invite Venue Admin<input type="email" name="email" required autoComplete="email"/></label><label>Primary admin reassignment<select name="reassignmentFrom" defaultValue="" required={primaryAdminByVenue.has(v.id)} aria-label={`Primary admin reassignment for ${v.name}`}><option value="" disabled={primaryAdminByVenue.has(v.id)}>{primaryAdminByVenue.has(v.id)?"Choose current primary admin":"No current primary admin"}</option>{primaryAdminByVenue.has(v.id)&&<option value={primaryAdminByVenue.get(v.id)!.user_id}>{profileById.get(primaryAdminByVenue.get(v.id)!.user_id)?.email} (current primary)</option>}</select></label><button>Send invitation</button></form>)}
      <div className="wq-admin-list">{invitationRows.map(i=><article className="wq-admin-row" key={i.id}><div><strong>{i.invited_email}</strong><span>{venueById.get(i.venue_id)?.name} · {i.invitation_status} · email {i.delivery_status} · expires {new Date(i.expires_at).toLocaleString()}</span></div>{i.invitation_status==="pending"&&<div className="wq-admin-actions"><form action={resendInvitationAction}><input type="hidden" name="invitationId" value={i.id}/><button className="wq-admin-secondary">Resend</button></form><form action={revokeInvitationAction}><input type="hidden" name="invitationId" value={i.id}/><button className="wq-admin-danger">Revoke</button></form></div>}</article>)}</div>
    </section>
  </main>;
}
