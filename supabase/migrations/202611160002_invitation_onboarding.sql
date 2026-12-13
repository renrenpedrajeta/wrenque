-- Invite-only V1 administration. No browser role can write protected tables
-- directly; all mutations pass through fixed-search-path SECURITY DEFINER RPCs.

-- Account rows for identities that predate migration 001 are recoverably
-- backfilled as pending only. Existing Auth identities receive no venue access
-- and cannot sign in to the app until an invitation is accepted.
insert into public.profiles(user_id,email,display_name,account_status,is_super_admin)
select u.id,lower(u.email),nullif(btrim(u.raw_user_meta_data->>'display_name'),''),'pending',false
from auth.users u
where u.email is not null
on conflict (user_id) do nothing;

drop index if exists public.venue_one_primary_admin_uidx;
create unique index venue_one_primary_admin_uidx
  on public.venue_memberships (venue_id)
  where role = 'venue_admin' and membership_status = 'active';

alter table public.venue_invitations
  add column if not exists delivery_status text not null default 'pending'
    check (delivery_status in ('pending', 'sent', 'failed')),
  add column if not exists primary_admin_reassignment_from uuid
    references public.profiles(user_id) on delete restrict;

create or replace function private.is_active_super_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles p
    where p.user_id = (select auth.uid()) and p.account_status = 'active'
      and p.is_super_admin);
$$;
revoke all on function private.is_active_super_admin() from public, anon;
grant execute on function private.is_active_super_admin() to authenticated;

create or replace function private.can_operate_venue(target_venue_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.venues v
    join public.venue_memberships m on m.venue_id=v.id
    join public.profiles p on p.user_id=m.user_id
    where v.id=target_venue_id and v.venue_status='active'
      and m.user_id=(select auth.uid()) and m.role='venue_admin'
      and m.membership_status='active' and p.account_status='active'
  );
$$;
revoke all on function private.can_operate_venue(uuid) from public, anon;
grant execute on function private.can_operate_venue(uuid) to authenticated;

drop policy if exists profiles_read_self on public.profiles;
create policy profiles_read_self_or_superadmin on public.profiles
  for select to authenticated using (
    user_id = (select auth.uid()) or private.is_active_super_admin()
  );
drop policy if exists venues_read_admin on public.venues;
create policy venues_read_admin_or_superadmin on public.venues
  for select to authenticated using (
    private.has_active_venue_admin(id) or private.is_active_super_admin()
  );
drop policy if exists invitations_read_admin on public.venue_invitations;
create policy invitations_read_admin_or_superadmin on public.venue_invitations
  for select to authenticated using (private.is_active_super_admin());
drop policy if exists memberships_read_self_or_admin on public.venue_memberships;
create policy memberships_read_self_or_admin_or_superadmin on public.venue_memberships
  for select to authenticated using (
    (user_id = (select auth.uid()) and private.is_active_account())
    or private.has_active_venue_admin(venue_id)
    or private.is_active_super_admin()
  );
drop policy if exists audit_events_read_actor_or_admin on public.security_audit_events;
create policy audit_events_read_actor_or_admin_or_superadmin on public.security_audit_events
  for select to authenticated using (
    (venue_id is null and actor_user_id = (select auth.uid()) and private.is_active_account())
    or (venue_id is not null and private.has_active_venue_admin(venue_id))
    or private.is_active_super_admin()
  );

create or replace function public.admin_create_venue(p_slug text, p_name text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare new_id uuid;
begin
  if not private.is_active_super_admin() then raise exception 'forbidden'; end if;
  insert into public.venues(slug, name, created_by)
  values (lower(btrim(p_slug)), btrim(p_name), auth.uid()) returning id into new_id;
  insert into public.security_audit_events(actor_user_id, venue_id, event_type, target_type, target_id)
  values (auth.uid(), new_id, 'venue.created', 'venue', new_id::text);
  return new_id;
end;
$$;

create or replace function public.admin_set_venue_status(p_venue_id uuid, p_status text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if not private.is_active_super_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('active', 'suspended', 'closed') then raise exception 'invalid status'; end if;
  update public.venues set venue_status=p_status, updated_at=now() where id=p_venue_id;
  if not found then raise exception 'venue not found'; end if;
  insert into public.security_audit_events(actor_user_id, venue_id, event_type, target_type, target_id)
  values (auth.uid(), p_venue_id, 'venue.status_changed', 'venue', p_venue_id::text);
end;
$$;

create or replace function public.admin_set_membership_status(p_membership_id uuid, p_status text)
returns void language plpgsql security definer set search_path = ''
as $$
declare m public.venue_memberships%rowtype;
begin
  if not private.is_active_super_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('active','suspended','revoked') then raise exception 'invalid status'; end if;
  select * into m from public.venue_memberships where id=p_membership_id for update;
  if not found then raise exception 'membership not found'; end if;
  if m.role='staff' and p_status='active' then raise exception 'Staff access is reserved and inactive in V1'; end if;
  if m.role='venue_admin' and m.membership_status='active' and p_status <> 'active'
    then raise exception 'reassign the primary Venue Admin through a replacement invitation first'; end if;
  update public.venue_memberships set membership_status=p_status, updated_at=now() where id=m.id;
  insert into public.security_audit_events(actor_user_id,venue_id,event_type,target_type,target_id,details)
  values(auth.uid(),m.venue_id,'membership.status_changed','membership',m.id::text,
    jsonb_build_object('user_id',m.user_id,'role',m.role,'status',p_status));
end;
$$;

create or replace function public.admin_set_account_status(p_user_id uuid, p_status text)
returns void language plpgsql security definer set search_path = ''
as $$
declare is_super boolean; current_state text;
begin
  if not private.is_active_super_admin() then raise exception 'forbidden'; end if;
  if p_status not in ('active','suspended','closed') then raise exception 'invalid status'; end if;
  select is_super_admin, account_status into is_super, current_state
    from public.profiles where user_id=p_user_id for update;
  if not found then raise exception 'account not found'; end if;
  if is_super then raise exception 'Super Admin account status requires protected out-of-band review'; end if;
  if p_status='active' and current_state <> 'suspended'
    then raise exception 'only a previously suspended account can be reactivated; pending accounts require invitation acceptance'; end if;
  update public.profiles set account_status=p_status,updated_at=now() where user_id=p_user_id;
  if p_status <> 'active' then
    update public.venue_memberships set membership_status='suspended',updated_at=now()
      where user_id=p_user_id and membership_status='active' and role='staff';
    -- A primary Venue Admin must first be reassigned through an invitation.
    if exists (select 1 from public.venue_memberships where user_id=p_user_id
      and role='venue_admin' and membership_status='active') then
      raise exception 'reassign primary Venue Admin access before suspending this account';
    end if;
    update public.venue_memberships set membership_status='suspended',updated_at=now()
      where user_id=p_user_id and membership_status='active';
  end if;
  insert into public.security_audit_events(actor_user_id,event_type,target_type,target_id,details)
    values(auth.uid(),'account.status_changed','profile',p_user_id::text,jsonb_build_object('status',p_status));
end;
$$;

-- Token verifiers are SHA-256 hex strings generated server-side from 256-bit
-- random tokens. A resend revokes every pending link before inserting its own.
create or replace function public.admin_issue_venue_invitation(
  p_venue_id uuid, p_email text, p_token_sha256 text, p_reassignment_from uuid default null
) returns uuid language plpgsql security definer set search_path = ''
as $$
declare invite_id uuid; normalized_email text;
begin
  if not private.is_active_super_admin() then raise exception 'forbidden'; end if;
  normalized_email := lower(btrim(p_email));
  if normalized_email = '' or normalized_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    then raise exception 'invalid email'; end if;
  if p_token_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'invalid verifier'; end if;
  perform 1 from public.venues where id=p_venue_id and venue_status = 'active' for update;
  if not found then raise exception 'venue unavailable'; end if;
  if exists (select 1 from public.venue_memberships where venue_id=p_venue_id
      and role='venue_admin' and membership_status='active')
     and not exists (select 1 from public.venue_memberships where venue_id=p_venue_id
      and user_id=p_reassignment_from and role='venue_admin' and membership_status='active')
    then raise exception 'replacement invitation must identify the current primary Venue Admin'; end if;
  if p_reassignment_from is not null and not exists (
    select 1 from public.venue_memberships where venue_id=p_venue_id
      and user_id=p_reassignment_from and role='venue_admin' and membership_status='active'
  ) then raise exception 'primary admin reassignment source is invalid'; end if;
  with invalidated as (
    update public.venue_invitations set invitation_status='revoked', revoked_at=now()
      where venue_id=p_venue_id and invited_email=normalized_email and invitation_status='pending'
      returning id, venue_id
  )
  insert into public.security_audit_events(actor_user_id, venue_id, event_type, target_type, target_id)
    select auth.uid(), venue_id, 'invitation.superseded', 'invitation', id::text from invalidated;
  insert into public.venue_invitations(
    venue_id, invited_email, role, token_sha256, invited_by, expires_at, primary_admin_reassignment_from
  ) values (p_venue_id, normalized_email, 'venue_admin', p_token_sha256, auth.uid(),
            now() + interval '48 hours', p_reassignment_from)
  returning id into invite_id;
  insert into public.security_audit_events(actor_user_id, venue_id, event_type, target_type, target_id)
  values (auth.uid(), p_venue_id, 'invitation.issued', 'invitation', invite_id::text);
  return invite_id;
end;
$$;

create or replace function public.admin_revoke_venue_invitation(p_invitation_id uuid)
returns void language plpgsql security definer set search_path = ''
as $$
declare v_id uuid;
begin
  if not private.is_active_super_admin() then raise exception 'forbidden'; end if;
  update public.venue_invitations set invitation_status='revoked', revoked_at=now()
    where id=p_invitation_id and invitation_status='pending' returning venue_id into v_id;
  if v_id is null then raise exception 'invitation is no longer pending'; end if;
  insert into public.security_audit_events(actor_user_id, venue_id, event_type, target_type, target_id)
  values (auth.uid(), v_id, 'invitation.revoked', 'invitation', p_invitation_id::text);
end;
$$;

-- The only invitation read available without a signed-in account is a narrowly
-- scoped server-role lookup; the verifier itself is never returned.
create or replace function public.inspect_invitation(p_token_sha256 text)
returns table(invitation_id uuid, invited_email text, venue_name text, invitation_status text,
              expires_at timestamptz, is_valid boolean)
language sql stable security definer set search_path = ''
as $$
  select i.id, i.invited_email, v.name, i.invitation_status, i.expires_at,
    (i.invitation_status='pending' and i.expires_at > now() and v.venue_status='active')
  from public.venue_invitations i join public.venues v on v.id=i.venue_id
  where i.token_sha256=p_token_sha256
  limit 1;
$$;

-- Atomic and replay-safe. auth.uid() and verified Auth email are authoritative;
-- callers cannot select a different account, venue, or role.
create or replace function public.accept_venue_invitation(p_token_sha256 text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare inv public.venue_invitations%rowtype; account_email text; account_state text; target_venue_id uuid;
begin
  if auth.uid() is null then raise exception 'sign-in required'; end if;
  select lower(u.email), case when u.email_confirmed_at is null then 'unverified' else 'verified' end
    into account_email, account_state from auth.users u where u.id=auth.uid();
  if account_state is distinct from 'verified' then raise exception 'verified sign-in required'; end if;
  select i.venue_id into target_venue_id from public.venue_invitations i where i.token_sha256=p_token_sha256;
  if not found then raise exception 'invitation invalid or expired'; end if;
  perform 1 from public.venues where id=target_venue_id and venue_status='active' for update;
  if not found then raise exception 'venue unavailable'; end if;
  select * into inv from public.venue_invitations where token_sha256=p_token_sha256 for update;
  if not found or inv.invitation_status <> 'pending' or inv.expires_at <= now()
    then raise exception 'invitation invalid or expired'; end if;
  if inv.invited_email <> account_email then raise exception 'invitation email mismatch'; end if;
  if inv.primary_admin_reassignment_from = auth.uid() then raise exception 'replacement must be a different account'; end if;
  select p.account_status into account_state from public.profiles p where p.user_id=auth.uid() for update;
  if account_state is null or account_state not in ('active','pending') then raise exception 'account unavailable'; end if;
  if account_state='pending' then
    update public.profiles set account_status='active', email=account_email, updated_at=now()
      where user_id=auth.uid();
  end if;
  if inv.primary_admin_reassignment_from is not null then
    update public.venue_memberships set membership_status='revoked', updated_at=now()
      where venue_id=inv.venue_id and user_id=inv.primary_admin_reassignment_from
        and role='venue_admin' and membership_status='active';
  end if;
  insert into public.venue_memberships(venue_id,user_id,role,membership_status)
    values(inv.venue_id,auth.uid(),'venue_admin','active')
    on conflict (venue_id,user_id) do update set role='venue_admin',membership_status='active',updated_at=now();
  update public.venue_invitations set invitation_status='accepted', accepted_by=auth.uid(), accepted_at=now()
    where id=inv.id;
  insert into public.security_audit_events(actor_user_id, venue_id, event_type, target_type, target_id)
    values(auth.uid(),inv.venue_id,'invitation.accepted','invitation',inv.id::text);
  if inv.primary_admin_reassignment_from is not null then
    insert into public.security_audit_events(actor_user_id,venue_id,event_type,target_type,target_id,details)
      values(auth.uid(),inv.venue_id,'venue.primary_admin_reassigned','membership',auth.uid()::text,
        jsonb_build_object('previous_user_id',inv.primary_admin_reassignment_from));
  end if;
  return inv.venue_id;
end;
$$;

-- Delivery status can only be written by server-role mail delivery code.
create or replace function public.set_invitation_delivery_status(p_invitation_id uuid, p_status text)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_status not in ('sent','failed') then raise exception 'invalid status'; end if;
  update public.venue_invitations set delivery_status=p_status
    where id=p_invitation_id and invitation_status='pending';
end;
$$;

revoke all on function public.admin_create_venue(text,text) from public, anon;
revoke all on function public.admin_set_venue_status(uuid,text) from public, anon;
revoke all on function public.admin_set_membership_status(uuid,text) from public, anon;
revoke all on function public.admin_set_account_status(uuid,text) from public, anon;
revoke all on function public.admin_issue_venue_invitation(uuid,text,text,uuid) from public, anon;
revoke all on function public.admin_revoke_venue_invitation(uuid) from public, anon;
revoke all on function public.inspect_invitation(text) from public, anon, authenticated;
revoke all on function public.accept_venue_invitation(text) from public, anon;
revoke all on function public.set_invitation_delivery_status(uuid,text) from public, anon, authenticated;
grant execute on function public.admin_create_venue(text,text) to authenticated;
grant execute on function public.admin_set_venue_status(uuid,text) to authenticated;
grant execute on function public.admin_set_membership_status(uuid,text) to authenticated;
grant execute on function public.admin_set_account_status(uuid,text) to authenticated;
grant execute on function public.admin_issue_venue_invitation(uuid,text,text,uuid) to authenticated;
grant execute on function public.admin_revoke_venue_invitation(uuid) to authenticated;
grant execute on function public.accept_venue_invitation(text) to authenticated;
grant execute on function public.inspect_invitation(text) to service_role;
grant execute on function public.set_invitation_delivery_status(uuid,text) to service_role;

-- No table write privileges are added to anon/authenticated. Controller and
-- live-operation mutations remain unavailable until separately reviewed.
