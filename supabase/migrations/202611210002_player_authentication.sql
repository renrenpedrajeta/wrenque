-- Phase 1 player identity foundation and server-enforced email OTP limits.
-- This migration does not modify venue, roster, queue, or match records.

create table public.player_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_status text not null default 'active'
    check (account_status in ('active', 'suspended', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.player_accounts enable row level security;
alter table public.player_accounts force row level security;
revoke all on public.player_accounts from public, anon, authenticated;
grant all on public.player_accounts to service_role;

create table public.player_email_challenges (
  id uuid primary key default gen_random_uuid(),
  email_digest text not null check (email_digest ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts integer not null default 0 check (attempts between 0 and 5),
  invalidated_at timestamptz,
  consumed_at timestamptz
);
create index player_email_challenges_email_created_idx
  on public.player_email_challenges (email_digest, created_at desc);
alter table public.player_email_challenges enable row level security;
alter table public.player_email_challenges force row level security;
revoke all on public.player_email_challenges from public, anon, authenticated;
grant all on public.player_email_challenges to service_role;

create or replace function public.begin_player_email_challenge(p_email_digest text)
returns table (challenge_id uuid, allowed boolean, retry_after_seconds integer)
language plpgsql security definer set search_path = ''
as $$
declare
  latest_request timestamptz;
  request_count integer;
  new_id uuid;
begin
  if p_email_digest !~ '^[0-9a-f]{64}$' then
    return query select null::uuid, false, 3600;
    return;
  end if;
  perform pg_advisory_xact_lock(pg_catalog.hashtextextended(p_email_digest, 0));
  delete from public.player_email_challenges c
    where c.created_at < pg_catalog.now() - interval '2 days';
  select max(c.created_at), count(*)::integer
    into latest_request, request_count
    from public.player_email_challenges c
    where c.email_digest = p_email_digest
      and c.created_at > pg_catalog.now() - interval '1 hour';
  if latest_request is not null and latest_request > pg_catalog.now() - interval '60 seconds' then
    return query select null::uuid, false,
      greatest(1, ceil(extract(epoch from (latest_request + interval '60 seconds' - pg_catalog.now())))::integer);
    return;
  end if;
  if request_count >= 5 then
    return query select null::uuid, false,
      greatest(1, ceil(extract(epoch from (latest_request + interval '1 hour' - pg_catalog.now())))::integer);
    return;
  end if;
  update public.player_email_challenges c
    set invalidated_at = pg_catalog.now()
    where c.email_digest = p_email_digest
      and c.consumed_at is null and c.invalidated_at is null;
  insert into public.player_email_challenges (email_digest, expires_at)
    values (p_email_digest, pg_catalog.now() + interval '10 minutes')
    returning id into new_id;
  return query select new_id, true, 0;
end;
$$;

create or replace function public.begin_player_email_attempt(p_challenge_id uuid, p_email_digest text)
returns table (allowed boolean, attempts_remaining integer, reason text)
language plpgsql security definer set search_path = ''
as $$
declare
  row_value public.player_email_challenges%rowtype;
begin
  select c.* into row_value from public.player_email_challenges c
    where c.id = p_challenge_id and c.email_digest = p_email_digest
    for update;
  if not found or row_value.invalidated_at is not null or row_value.consumed_at is not null
    or row_value.expires_at <= pg_catalog.now() then
    return query select false, 0, 'inactive'::text;
    return;
  end if;
  if row_value.attempts >= 5 then
    return query select false, 0, 'exhausted'::text;
    return;
  end if;
  update public.player_email_challenges c set attempts = c.attempts + 1 where c.id = p_challenge_id;
  return query select true, 4 - row_value.attempts, 'active'::text;
end;
$$;

create or replace function public.consume_player_email_challenge(p_challenge_id uuid, p_email_digest text)
returns boolean
language plpgsql security definer set search_path = ''
as $$
declare changed integer;
begin
  update public.player_email_challenges c set consumed_at = pg_catalog.now()
    where c.id = p_challenge_id and c.email_digest = p_email_digest
      and c.invalidated_at is null and c.consumed_at is null
      and c.expires_at > pg_catalog.now() and c.attempts between 1 and 5;
  get diagnostics changed = row_count;
  return changed = 1;
end;
$$;

revoke all on function public.begin_player_email_challenge(text) from public, anon, authenticated;
revoke all on function public.begin_player_email_attempt(uuid,text) from public, anon, authenticated;
revoke all on function public.consume_player_email_challenge(uuid,text) from public, anon, authenticated;
grant execute on function public.begin_player_email_challenge(text) to service_role;
grant execute on function public.begin_player_email_attempt(uuid,text) to service_role;
grant execute on function public.consume_player_email_challenge(uuid,text) to service_role;
