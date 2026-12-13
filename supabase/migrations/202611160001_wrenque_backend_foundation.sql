-- Wrenque V1 backend foundation. This migration does not read, overwrite, or
-- delete existing localStorage data.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  account_status text not null default 'pending'
    check (account_status in ('pending', 'active', 'suspended', 'closed')),
  is_super_admin boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index profiles_email_lower_uidx
  on public.profiles (lower(email)) where email is not null;

create table public.venues (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique
    check (slug = lower(slug) and slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null check (length(btrim(name)) between 1 and 120),
  venue_status text not null default 'active'
    check (venue_status in ('active', 'suspended', 'closed')),
  created_by uuid not null references public.profiles(user_id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.venue_memberships (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id) on delete restrict,
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  role text not null check (role in ('venue_admin', 'staff')),
  membership_status text not null default 'invited'
    check (membership_status in ('invited', 'active', 'suspended', 'revoked')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, user_id),
  unique (venue_id, user_id, role)
);
create index venue_memberships_user_status_idx
  on public.venue_memberships (user_id, membership_status, venue_id);
create unique index venue_one_primary_admin_uidx
  on public.venue_memberships (venue_id)
  where role = 'venue_admin' and membership_status in ('invited', 'active');

create table public.venue_invitations (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id) on delete restrict,
  invited_email text not null check (invited_email = lower(invited_email)),
  role text not null default 'venue_admin' check (role in ('venue_admin', 'staff')),
  token_sha256 text not null unique check (token_sha256 ~ '^[0-9a-f]{64}$'),
  invitation_status text not null default 'pending'
    check (invitation_status in ('pending', 'accepted', 'revoked', 'expired')),
  invited_by uuid not null references public.profiles(user_id) on delete restrict,
  expires_at timestamptz not null,
  accepted_by uuid references public.profiles(user_id) on delete restrict,
  accepted_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  check ((accepted_at is null) = (accepted_by is null))
);
create unique index venue_pending_invitation_email_uidx
  on public.venue_invitations (venue_id, invited_email)
  where invitation_status = 'pending';

-- Supabase Auth owns recovery tokens and delivery. This table records provider
-- workflow events only; no OTP, password, or bearer token is stored here.
create table public.account_recovery_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(user_id) on delete set null,
  provider_request_id uuid,
  event_type text not null check (event_type in ('requested', 'completed', 'failed', 'revoked')),
  created_at timestamptz not null default now()
);

create table public.trusted_devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  device_key_sha256 text not null check (device_key_sha256 ~ '^[0-9a-f]{64}$'),
  display_label text check (display_label is null or length(display_label) <= 120),
  trusted_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, id),
  unique (user_id, device_key_sha256)
);

-- Auth remains the session authority. Only an opaque provider session UUID is
-- mirrored for audit/revocation; bearer tokens are never persisted here.
create table public.user_sessions (
  provider_session_id uuid primary key,
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  trusted_device_id uuid,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  foreign key (user_id, trusted_device_id)
    references public.trusted_devices(user_id, id) on delete restrict
);
create index user_sessions_user_active_idx
  on public.user_sessions (user_id, expires_at) where revoked_at is null;

create table public.venue_controller_ownership (
  venue_id uuid primary key references public.venues(id) on delete restrict,
  owner_user_id uuid not null references public.profiles(user_id) on delete restrict,
  owner_role text not null default 'venue_admin' check (owner_role = 'venue_admin'),
  generation bigint not null default 1 check (generation > 0),
  claimed_at timestamptz not null default now(),
  lease_expires_at timestamptz,
  released_at timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (venue_id, owner_user_id, owner_role)
    references public.venue_memberships(venue_id, user_id, role) on delete restrict
);

create table public.venue_live_sessions (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references public.venues(id) on delete restrict,
  name text not null check (length(btrim(name)) between 1 and 120),
  session_status text not null default 'active'
    check (session_status in ('active', 'paused', 'ended', 'archived')),
  state_schema_version integer not null default 1 check (state_schema_version > 0),
  created_by uuid not null references public.profiles(user_id) on delete restrict,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, id),
  check ((session_status in ('ended', 'archived')) = (ended_at is not null))
);
create index venue_live_sessions_recent_idx
  on public.venue_live_sessions (venue_id, created_at desc);

create table public.venue_live_state (
  venue_id uuid not null,
  live_session_id uuid not null,
  state_schema_version integer not null check (state_schema_version > 0),
  state_version bigint not null default 1 check (state_version > 0),
  snapshot jsonb not null check (jsonb_typeof(snapshot) = 'object'),
  updated_by uuid not null references public.profiles(user_id) on delete restrict,
  updated_at timestamptz not null default now(),
  primary key (venue_id, live_session_id),
  foreign key (venue_id, live_session_id)
    references public.venue_live_sessions(venue_id, id) on delete restrict
);

-- Append-only idempotent operation history; snapshots can be reconstructed
-- after an interrupted write or import.
create table public.venue_live_operations (
  operation_id bigint generated always as identity primary key,
  venue_id uuid not null,
  live_session_id uuid not null,
  idempotency_key uuid not null,
  operation_type text not null check (length(btrim(operation_type)) between 1 and 80),
  operation_schema_version integer not null default 1 check (operation_schema_version > 0),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  actor_user_id uuid not null references public.profiles(user_id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (venue_id, idempotency_key),
  foreign key (venue_id, live_session_id)
    references public.venue_live_sessions(venue_id, id) on delete restrict
);
create index venue_live_operations_session_order_idx
  on public.venue_live_operations (venue_id, live_session_id, operation_id);

-- Immutable source snapshot, idempotent import identity, and recovery status.
-- Migration is an explicit later workflow; this migration never imports browser
-- records or alters the existing Wrenque localStorage store.
create table public.local_migration_batches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete restrict,
  target_venue_id uuid references public.venues(id) on delete restrict,
  target_live_session_id uuid,
  source_format text not null check (source_format = 'wrenque-localstorage-v1'),
  source_schema_version integer not null check (source_schema_version > 0),
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  source_snapshot jsonb not null check (jsonb_typeof(source_snapshot) = 'object'),
  migration_status text not null default 'captured'
    check (migration_status in ('captured', 'validated', 'imported', 'failed', 'abandoned')),
  validation_report jsonb not null default '{}'::jsonb
    check (jsonb_typeof(validation_report) = 'object'),
  imported_at timestamptz,
  created_at timestamptz not null default now(),
  unique (user_id, source_format, source_sha256),
  foreign key (target_venue_id, target_live_session_id)
    references public.venue_live_sessions(venue_id, id) on delete restrict,
  check (target_live_session_id is null or target_venue_id is not null),
  check ((migration_status = 'imported') = (imported_at is not null))
);

create table public.security_audit_events (
  id bigint generated always as identity primary key,
  actor_user_id uuid references public.profiles(user_id) on delete set null,
  venue_id uuid references public.venues(id) on delete restrict,
  event_type text not null check (length(btrim(event_type)) between 1 and 100),
  target_type text,
  target_id text,
  request_id uuid,
  details jsonb not null default '{}'::jsonb check (jsonb_typeof(details) = 'object'),
  created_at timestamptz not null default now()
);
create index security_audit_events_venue_recent_idx
  on public.security_audit_events (venue_id, created_at desc);
create index security_audit_events_actor_recent_idx
  on public.security_audit_events (actor_user_id, created_at desc);

create or replace function private.is_active_account()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.user_id = (select auth.uid()) and p.account_status = 'active'
  );
$$;

create or replace function private.has_active_venue_admin(target_venue_id uuid)
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from public.venue_memberships m
    join public.profiles p on p.user_id = m.user_id
    where m.venue_id = target_venue_id
      and m.user_id = (select auth.uid())
      and m.role = 'venue_admin'
      and m.membership_status = 'active'
      and p.account_status = 'active'
  );
$$;
revoke all on function private.is_active_account() from public, anon;
revoke all on function private.has_active_venue_admin(uuid) from public, anon;
grant execute on function private.is_active_account() to authenticated;
grant execute on function private.has_active_venue_admin(uuid) to authenticated;

create or replace function private.create_pending_profile_for_auth_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (user_id, email, display_name, account_status, is_super_admin)
  values (
    new.id,
    lower(new.email),
    nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
    'pending',
    false
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;
revoke all on function private.create_pending_profile_for_auth_user() from public, anon, authenticated;
drop trigger if exists wrenque_create_pending_profile on auth.users;
create trigger wrenque_create_pending_profile after insert on auth.users
  for each row execute function private.create_pending_profile_for_auth_user();

create or replace function private.prevent_migration_source_rewrite()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.source_format is distinct from old.source_format
     or new.source_schema_version is distinct from old.source_schema_version
     or new.source_sha256 is distinct from old.source_sha256
     or new.source_snapshot is distinct from old.source_snapshot
     or new.created_at is distinct from old.created_at then
    raise exception 'migration source snapshots are immutable';
  end if;
  return new;
end;
$$;
create trigger local_migration_source_immutable
  before update on public.local_migration_batches
  for each row execute function private.prevent_migration_source_rewrite();

do $$
declare
  table_name text;
  protected_tables text[] := array[
    'profiles', 'venues', 'venue_memberships', 'venue_invitations',
    'account_recovery_events', 'trusted_devices', 'user_sessions',
    'venue_controller_ownership', 'venue_live_sessions', 'venue_live_state',
    'venue_live_operations', 'local_migration_batches', 'security_audit_events'
  ];
begin
  foreach table_name in array protected_tables loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all privileges on table public.%I from public, anon, authenticated', table_name);
    execute format('grant select on table public.%I to authenticated', table_name);
  end loop;
end;
$$;

create policy profiles_read_self on public.profiles
  for select to authenticated using (user_id = (select auth.uid()));
create policy venues_read_admin on public.venues
  for select to authenticated using (private.has_active_venue_admin(id));
create policy memberships_read_self_or_admin on public.venue_memberships
  for select to authenticated using (
    (user_id = (select auth.uid()) and private.is_active_account())
    or private.has_active_venue_admin(venue_id)
  );
create policy invitations_read_admin on public.venue_invitations
  for select to authenticated using (private.has_active_venue_admin(venue_id));
create policy recovery_events_read_self on public.account_recovery_events
  for select to authenticated using (
    user_id = (select auth.uid()) and private.is_active_account()
  );
create policy trusted_devices_read_self on public.trusted_devices
  for select to authenticated using (
    user_id = (select auth.uid()) and private.is_active_account()
  );
create policy user_sessions_read_self on public.user_sessions
  for select to authenticated using (
    user_id = (select auth.uid()) and private.is_active_account()
  );
create policy controller_ownership_read_admin on public.venue_controller_ownership
  for select to authenticated using (private.has_active_venue_admin(venue_id));
create policy live_sessions_read_admin on public.venue_live_sessions
  for select to authenticated using (private.has_active_venue_admin(venue_id));
create policy live_state_read_admin on public.venue_live_state
  for select to authenticated using (private.has_active_venue_admin(venue_id));
create policy live_operations_read_admin on public.venue_live_operations
  for select to authenticated using (private.has_active_venue_admin(venue_id));
create policy migration_batches_read_owner_or_admin on public.local_migration_batches
  for select to authenticated using (
    (user_id = (select auth.uid()) and private.is_active_account())
    or (target_venue_id is not null and private.has_active_venue_admin(target_venue_id))
  );
create policy audit_events_read_actor_or_admin on public.security_audit_events
  for select to authenticated using (
    (venue_id is null and actor_user_id = (select auth.uid()) and private.is_active_account())
    or (venue_id is not null and private.has_active_venue_admin(venue_id))
  );

-- Authenticated users intentionally receive no direct INSERT/UPDATE/DELETE.
-- Future server writes must authorize the verified user and keep RLS enabled;
-- service-role credentials are not used by this application foundation.

