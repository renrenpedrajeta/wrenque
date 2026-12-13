-- Prompt 4: versioned venue operational snapshots and safe localStorage import.
-- Server persistence remains disabled until Prompt 5 controller checks are ready.
create extension if not exists pgcrypto with schema extensions;

create table public.wrenque_release_flags (
  flag_key text primary key,
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
revoke all on table public.wrenque_release_flags from public, anon, authenticated;
insert into public.wrenque_release_flags(flag_key,enabled)
values ('server_persistence',false)
on conflict (flag_key) do nothing;

create table public.venue_operational_state (
  venue_id uuid primary key references public.venues(id) on delete restrict,
  state_schema_version integer not null check (state_schema_version > 0),
  state_version bigint not null check (state_version > 0),
  snapshot jsonb not null check (jsonb_typeof(snapshot)='object'),
  snapshot_sha256 text not null check (snapshot_sha256 ~ '^[0-9a-f]{64}$'),
  updated_by uuid not null references public.profiles(user_id) on delete restrict,
  updated_at timestamptz not null default now()
);
alter table public.venue_operational_state enable row level security;
revoke all on table public.venue_operational_state from public,anon,authenticated;
grant select on table public.venue_operational_state to authenticated;
create policy operational_state_read_admin on public.venue_operational_state
  for select to authenticated using (private.can_operate_venue(venue_id));

create table public.venue_state_operations (
  operation_id bigint generated always as identity primary key,
  venue_id uuid not null references public.venues(id) on delete restrict,
  idempotency_key uuid not null,
  operation_type text not null check (length(btrim(operation_type)) between 1 and 80),
  operation_schema_version integer not null default 1 check (operation_schema_version > 0),
  resulting_state_version bigint not null check (resulting_state_version > 0),
  payload_sha256 text not null check (payload_sha256 ~ '^[0-9a-f]{64}$'),
  actor_user_id uuid not null references public.profiles(user_id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (venue_id,idempotency_key)
);
alter table public.venue_state_operations enable row level security;
revoke all on table public.venue_state_operations from public,anon,authenticated;
grant select on table public.venue_state_operations to authenticated;
create policy state_operations_read_admin on public.venue_state_operations
  for select to authenticated using (private.can_operate_venue(venue_id));

-- A venue can have at most one live session; a paused session is still live.
do $$
begin
  if exists (
    select 1 from public.venue_live_sessions
    where session_status in ('active','paused')
    group by venue_id having count(*)>1
  ) then
    raise exception 'Existing venues have multiple active sessions; resolve these records before applying the persistence migration.';
  end if;
end;
$$;
create unique index venue_one_active_live_session_uidx
  on public.venue_live_sessions(venue_id)
  where session_status in ('active','paused');

-- Scope import identities by venue; the older global uniqueness prevented the
-- same browser backup from being safely reviewed for a second venue.
alter table public.local_migration_batches
  drop constraint if exists local_migration_batches_user_id_source_format_source_sha256_key;
create unique index local_migration_batch_source_uidx
  on public.local_migration_batches(user_id,target_venue_id,source_format,source_sha256);

create or replace function private.is_verified_wrenque_session()
returns boolean language sql stable security definer set search_path=''
as $$
  select exists (
    select 1 from public.user_sessions s
    left join public.trusted_devices d
      on d.id=s.trusted_device_id and d.user_id=s.user_id
    where s.provider_session_id=private.current_auth_session_id()
      and s.user_id=(select auth.uid()) and s.revoked_at is null and s.expires_at>now()
      and (s.trusted_device_id is null or (d.id is not null and d.revoked_at is null and d.expires_at>now()))
  );
$$;
revoke all on function private.is_verified_wrenque_session() from public,anon;
grant execute on function private.is_verified_wrenque_session() to authenticated;

-- Existing venue-state read policies predate device verification. Replace them
-- before storing operational snapshots so password-only sessions cannot read them.
drop policy if exists operational_state_read_admin on public.venue_operational_state;
create policy operational_state_read_verified_admin on public.venue_operational_state
  for select to authenticated using (private.can_operate_venue(venue_id) and private.is_verified_wrenque_session());
drop policy if exists state_operations_read_admin on public.venue_state_operations;
create policy state_operations_read_verified_admin on public.venue_state_operations
  for select to authenticated using (private.can_operate_venue(venue_id) and private.is_verified_wrenque_session());
drop policy if exists live_sessions_read_admin on public.venue_live_sessions;
create policy live_sessions_read_verified_admin on public.venue_live_sessions
  for select to authenticated using (private.can_operate_venue(venue_id) and private.is_verified_wrenque_session());
drop policy if exists live_state_read_admin on public.venue_live_state;
create policy live_state_read_verified_admin on public.venue_live_state
  for select to authenticated using (private.can_operate_venue(venue_id) and private.is_verified_wrenque_session());
drop policy if exists live_operations_read_admin on public.venue_live_operations;
create policy live_operations_read_verified_admin on public.venue_live_operations
  for select to authenticated using (private.can_operate_venue(venue_id) and private.is_verified_wrenque_session());
drop policy if exists migration_batches_read_owner_or_admin on public.local_migration_batches;
create policy migration_batches_read_verified_owner_or_admin on public.local_migration_batches
  for select to authenticated using (
    (user_id=(select auth.uid()) and private.is_active_account() and private.is_verified_wrenque_session())
    or (target_venue_id is not null and private.can_operate_venue(target_venue_id) and private.is_verified_wrenque_session())
  );

create or replace function private.validate_wrenque_snapshot(p_snapshot jsonb)
returns void language plpgsql immutable set search_path=''
as $$
declare active_count integer; active_id text;
begin
  if jsonb_typeof(p_snapshot) is distinct from 'object'
     or jsonb_typeof(p_snapshot->'players') is distinct from 'array'
     or jsonb_typeof(p_snapshot->'sessions') is distinct from 'array'
     or not (p_snapshot ? 'activeSessionId') then
    raise exception 'Snapshot format is invalid.';
  end if;
  if octet_length(convert_to(p_snapshot::text,'UTF8'))>5000000 then
    raise exception 'Snapshot exceeds the 5 MB limit.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_snapshot->'players') p
    where jsonb_typeof(p)<>'object' or coalesce(p->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(btrim(p->>'name'),'')=''
  ) then raise exception 'Snapshot contains an invalid player record.'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_snapshot->'sessions') s
    where jsonb_typeof(s)<>'object' or coalesce(s->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      or coalesce(s->>'status','') not in ('active','ended')
      or jsonb_typeof(s->'playerIds') is distinct from 'array'
      or jsonb_typeof(s->'waitingQueue') is distinct from 'array'
  ) then raise exception 'Snapshot contains an invalid session record.'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_snapshot->'players') p
    group by lower(btrim(p->>'name')) having count(*)>1
  ) then raise exception 'Snapshot contains duplicate player names; review before migration.'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_snapshot->'players') p
    group by p->>'id' having count(*)>1
  ) or exists (
    select 1 from jsonb_array_elements(p_snapshot->'sessions') s
    group by s->>'id' having count(*)>1
  ) then raise exception 'Snapshot contains duplicate stable IDs; review before migration.'; end if;
  select count(*),max(s->>'id') filter (where s->>'status'='active')
    into active_count,active_id from jsonb_array_elements(p_snapshot->'sessions') s
    where s->>'status'='active';
  if active_count>1 then raise exception 'Snapshot contains multiple active sessions.'; end if;
  if (p_snapshot->>'activeSessionId') is distinct from active_id then
    raise exception 'Active session pointer does not match the session records.';
  end if;
end;
$$;
revoke all on function private.validate_wrenque_snapshot(jsonb) from public,anon,authenticated;

create or replace function private.assert_migration_preserves_records(p_old jsonb,p_source jsonb,p_merged jsonb)
returns void language plpgsql immutable set search_path=''
as $$
declare item jsonb; collection_name text;
begin
  foreach collection_name in array array['players','sessions'] loop
    for item in select value from jsonb_array_elements(coalesce(p_old->collection_name,'[]'::jsonb)) loop
      if not exists(select 1 from jsonb_array_elements(p_merged->collection_name) m where m=item) then
        raise exception 'Migration merge dropped or changed existing server % data.',collection_name;
      end if;
    end loop;
    for item in select value from jsonb_array_elements(coalesce(p_source->collection_name,'[]'::jsonb)) loop
      if not exists(select 1 from jsonb_array_elements(p_merged->collection_name) m where m=item) then
        raise exception 'Migration merge dropped or changed local % data.',collection_name;
      end if;
    end loop;
  end loop;
end;
$$;
revoke all on function private.assert_migration_preserves_records(jsonb,jsonb,jsonb) from public,anon,authenticated;

create or replace function private.sync_venue_session_metadata(p_venue_id uuid,p_snapshot jsonb,p_actor uuid)
returns void language plpgsql security definer set search_path=''
as $$
declare item jsonb; session_id uuid; session_name text; session_status text; session_created timestamptz;
begin
  for item in select value from jsonb_array_elements(p_snapshot->'sessions') loop
    session_id := (item->>'id')::uuid;
    session_name := left(coalesce(nullif(btrim(item->>'name'),''),'Open play session'),120);
    session_status := item->>'status';
    session_created := coalesce((item->>'createdAt')::timestamptz,now());
    if exists(select 1 from public.venue_live_sessions where venue_id=p_venue_id and id=session_id and session_status='ended' and (item->>'status')='active') then
      raise exception 'An ended session cannot be restored as active.';
    end if;
    insert into public.venue_live_sessions(venue_id,id,name,session_status,state_schema_version,created_by,started_at,ended_at)
      values(p_venue_id,session_id,session_name,session_status,1,p_actor,session_created,
        case when session_status='ended' then now() else null end)
    on conflict (venue_id,id) do update set
      name=excluded.name,
      session_status=excluded.session_status,
      ended_at=case when excluded.session_status='ended' then coalesce(public.venue_live_sessions.ended_at,now()) else null end,
      updated_at=now();
  end loop;
end;
$$;
revoke all on function private.sync_venue_session_metadata(uuid,jsonb,uuid) from public,anon,authenticated;

create or replace function public.save_venue_operational_state(
  p_venue_id uuid,p_expected_version bigint,p_idempotency_key uuid,
  p_operation_type text,p_snapshot jsonb,p_controller_generation bigint
) returns bigint language plpgsql security definer set search_path=''
as $$
declare actor uuid:=auth.uid(); auth_session uuid:=private.current_auth_session_id();
  current_version bigint:=0; new_version bigint; existing_op public.venue_state_operations%rowtype;
  snapshot_digest text; current_snapshot jsonb;
begin
  if actor is null or auth_session is null or not private.is_verified_wrenque_session() then raise exception 'Verified account session required.'; end if;
  if not private.can_operate_venue(p_venue_id) then raise exception 'Active Venue Admin membership required.'; end if;
  if not exists(select 1 from public.wrenque_release_flags where flag_key='server_persistence' and enabled) then raise exception 'Server persistence release gate is disabled.'; end if;
  if not exists(select 1 from public.venue_controller_ownership c where c.venue_id=p_venue_id and c.owner_user_id=actor
    and c.generation=p_controller_generation and c.released_at is null and c.lease_expires_at>now()) then
    raise exception 'Active venue controller generation required.';
  end if;
  if p_expected_version<0 or p_idempotency_key is null or length(btrim(p_operation_type)) not between 1 and 80 then raise exception 'Invalid state operation.'; end if;
  perform 1 from public.venues where id=p_venue_id and venue_status='active' for update;
  if not found then raise exception 'Venue is unavailable.'; end if;
  perform private.validate_wrenque_snapshot(p_snapshot);
  snapshot_digest:=encode(extensions.digest(convert_to(p_snapshot::text,'UTF8'),'sha256'),'hex');
  select * into existing_op from public.venue_state_operations where venue_id=p_venue_id and idempotency_key=p_idempotency_key;
  if found then
    if existing_op.actor_user_id<>actor or existing_op.payload_sha256<>snapshot_digest or existing_op.operation_type<>p_operation_type then
      raise exception 'Idempotency key was reused with different data.';
    end if;
    return existing_op.resulting_state_version;
  end if;
  select state_version,snapshot into current_version,current_snapshot from public.venue_operational_state where venue_id=p_venue_id for update;
  current_version:=coalesce(current_version,0);
  if current_version<>p_expected_version then raise exception 'State version conflict; reload authoritative venue data.'; end if;
  new_version:=current_version+1;
  perform private.sync_venue_session_metadata(p_venue_id,p_snapshot,actor);
  insert into public.venue_operational_state(venue_id,state_schema_version,state_version,snapshot,snapshot_sha256,updated_by,updated_at)
    values(p_venue_id,1,new_version,p_snapshot,snapshot_digest,actor,now())
  on conflict (venue_id) do update set state_schema_version=1,state_version=new_version,snapshot=p_snapshot,
    snapshot_sha256=snapshot_digest,updated_by=actor,updated_at=now();
  insert into public.venue_state_operations(venue_id,idempotency_key,operation_type,resulting_state_version,payload_sha256,actor_user_id)
    values(p_venue_id,p_idempotency_key,p_operation_type,new_version,snapshot_digest,actor);
  insert into public.security_audit_events(actor_user_id,venue_id,event_type,target_type,target_id,details)
    values(actor,p_venue_id,'venue.state.saved','operational_state',p_venue_id::text,jsonb_build_object('state_version',new_version,'operation_type',p_operation_type));
  return new_version;
end;
$$;

create or replace function public.capture_local_wrenque_backup(p_venue_id uuid,p_snapshot jsonb)
returns table(batch_id uuid,source_sha256 text) language plpgsql security definer set search_path=''
as $$
declare actor uuid:=auth.uid(); auth_session uuid:=private.current_auth_session_id(); snapshot_digest text;
begin
  if actor is null or auth_session is null or not private.is_verified_wrenque_session() then raise exception 'Verified account session required.'; end if;
  if not private.can_operate_venue(p_venue_id) then raise exception 'Active Venue Admin membership required.'; end if;
  perform private.validate_wrenque_snapshot(p_snapshot);
  snapshot_digest:=encode(extensions.digest(convert_to(p_snapshot::text,'UTF8'),'sha256'),'hex');
  insert into public.local_migration_batches(user_id,target_venue_id,source_format,source_schema_version,source_sha256,source_snapshot)
    values(actor,p_venue_id,'wrenque-localstorage-v1',1,snapshot_digest,p_snapshot)
  on conflict (user_id,target_venue_id,source_format,source_sha256) do nothing;
  select b.id,b.source_sha256 into batch_id,source_sha256 from public.local_migration_batches b
    where b.user_id=actor and b.target_venue_id=p_venue_id and b.source_format='wrenque-localstorage-v1' and b.source_sha256=snapshot_digest;
  return next;
end;
$$;

create or replace function public.import_local_wrenque_backup(
  p_batch_id uuid,p_expected_version bigint,p_confirm_existing boolean,p_idempotency_key uuid,p_merged_snapshot jsonb
) returns bigint language plpgsql security definer set search_path=''
as $$
declare actor uuid:=auth.uid(); batch public.local_migration_batches%rowtype; current_version bigint:=0;
  current_snapshot jsonb; new_version bigint; snapshot_digest text; existing_op public.venue_state_operations%rowtype;
  active_session text;
begin
  if actor is null or private.current_auth_session_id() is null or not private.is_verified_wrenque_session() then raise exception 'Verified account session required.'; end if;
  select * into batch from public.local_migration_batches where id=p_batch_id and user_id=actor for update;
  if not found or batch.target_venue_id is null or batch.source_format<>'wrenque-localstorage-v1' then raise exception 'Backup batch is unavailable.'; end if;
  if not private.can_operate_venue(batch.target_venue_id) then raise exception 'Active Venue Admin membership required.'; end if;
  if batch.migration_status='imported' then
    return coalesce((batch.validation_report->>'state_version')::bigint,0);
  end if;
  perform private.validate_wrenque_snapshot(p_merged_snapshot);
  snapshot_digest:=encode(extensions.digest(convert_to(p_merged_snapshot::text,'UTF8'),'sha256'),'hex');
  perform 1 from public.venues where id=batch.target_venue_id and venue_status='active' for update;
  if not found then raise exception 'Venue is unavailable.'; end if;
  select * into existing_op from public.venue_state_operations where venue_id=batch.target_venue_id and idempotency_key=p_idempotency_key;
  if found then
    if existing_op.actor_user_id<>actor or existing_op.operation_type<>'localstorage_import' or existing_op.payload_sha256<>snapshot_digest then raise exception 'Idempotency key was reused with different data.'; end if;
    return existing_op.resulting_state_version;
  end if;
  select state_version,snapshot into current_version,current_snapshot from public.venue_operational_state where venue_id=batch.target_venue_id for update;
  current_version:=coalesce(current_version,0);
  if current_version<>p_expected_version then raise exception 'Server state changed after review; reload and review the migration again.'; end if;
  if (current_version>0 or exists(select 1 from public.venue_live_sessions where venue_id=batch.target_venue_id)
      or exists(select 1 from public.venue_live_state where venue_id=batch.target_venue_id)
      or exists(select 1 from public.venue_live_operations where venue_id=batch.target_venue_id))
     and p_confirm_existing is not true then raise exception 'Existing server data requires explicit operator confirmation.'; end if;
  if current_version=0 and (exists(select 1 from public.venue_live_sessions where venue_id=batch.target_venue_id)
      or exists(select 1 from public.venue_live_state where venue_id=batch.target_venue_id)
      or exists(select 1 from public.venue_live_operations where venue_id=batch.target_venue_id)) then
    raise exception 'Legacy server session data exists without a complete operational snapshot; manually reconcile before import.';
  end if;
  if exists(select 1 from public.venue_live_state where venue_id=batch.target_venue_id)
     or exists(select 1 from public.venue_live_operations where venue_id=batch.target_venue_id) then
    raise exception 'Legacy server session states or operations require manual reconciliation before import.';
  end if;
  if current_version>0 and exists(
    select 1 from public.venue_live_sessions s where s.venue_id=batch.target_venue_id
      and not exists(select 1 from jsonb_array_elements(current_snapshot->'sessions') current_session where current_session->>'id'=s.id::text)
  ) then raise exception 'Server session metadata is missing from the authoritative snapshot; manual reconciliation is required.'; end if;
  if current_version>0 then perform private.assert_migration_preserves_records(current_snapshot,batch.source_snapshot,p_merged_snapshot);
  else
    if p_merged_snapshot is distinct from batch.source_snapshot then raise exception 'First import must exactly match the captured backup.'; end if;
    perform private.assert_migration_preserves_records('{}'::jsonb,batch.source_snapshot,p_merged_snapshot);
  end if;
  new_version:=current_version+1;
  perform private.sync_venue_session_metadata(batch.target_venue_id,p_merged_snapshot,actor);
  insert into public.venue_operational_state(venue_id,state_schema_version,state_version,snapshot,snapshot_sha256,updated_by,updated_at)
    values(batch.target_venue_id,1,new_version,p_merged_snapshot,snapshot_digest,actor,now())
  on conflict (venue_id) do update set state_schema_version=1,state_version=new_version,snapshot=p_merged_snapshot,
    snapshot_sha256=snapshot_digest,updated_by=actor,updated_at=now();
  insert into public.venue_state_operations(venue_id,idempotency_key,operation_type,resulting_state_version,payload_sha256,actor_user_id)
    values(batch.target_venue_id,p_idempotency_key,'localstorage_import',new_version,snapshot_digest,actor);
  active_session:=p_merged_snapshot->>'activeSessionId';
  update public.local_migration_batches set migration_status='imported',imported_at=now(),target_live_session_id=active_session::uuid,
    validation_report=jsonb_build_object('result','imported','state_version',new_version)
    where id=batch.id;
  insert into public.security_audit_events(actor_user_id,venue_id,event_type,target_type,target_id,details)
    values(actor,batch.target_venue_id,'venue.localstorage.imported','migration_batch',batch.id::text,jsonb_build_object('state_version',new_version,'source_sha256',batch.source_sha256,'confirmed_existing_data',current_version>0));
  return new_version;
end;
$$;

revoke all on function public.save_venue_operational_state(uuid,bigint,uuid,text,jsonb,bigint) from public,anon;
revoke all on function public.capture_local_wrenque_backup(uuid,jsonb) from public,anon;
revoke all on function public.import_local_wrenque_backup(uuid,bigint,boolean,uuid,jsonb) from public,anon;
grant execute on function public.save_venue_operational_state(uuid,bigint,uuid,text,jsonb,bigint) to authenticated;
grant execute on function public.capture_local_wrenque_backup(uuid,jsonb) to authenticated;
grant execute on function public.import_local_wrenque_backup(uuid,bigint,boolean,uuid,jsonb) to authenticated;

