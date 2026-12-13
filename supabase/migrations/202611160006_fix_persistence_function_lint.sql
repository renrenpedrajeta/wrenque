-- Correct the persistence-function lint findings without rewriting migration
-- history. Function signatures, security-definer boundaries, search paths,
-- grants, and backup identity remain unchanged.

create or replace function private.sync_venue_session_metadata(
  p_venue_id uuid,
  p_snapshot jsonb,
  p_actor uuid
)
returns void
language plpgsql
security definer
set search_path=''
as $$
declare
  item jsonb;
  session_id uuid;
  session_name text;
  session_status text;
  session_created timestamptz;
begin
  for item in select value from jsonb_array_elements(p_snapshot->'sessions') loop
    session_id := (item->>'id')::uuid;
    session_name := left(coalesce(nullif(btrim(item->>'name'),''),'Open play session'),120);
    session_status := item->>'status';
    session_created := coalesce((item->>'createdAt')::timestamptz,now());

    if exists (
      select 1
      from public.venue_live_sessions as live_session
      where live_session.venue_id = p_venue_id
        and live_session.id = session_id
        and live_session.session_status = 'ended'
        and (item->>'status') = 'active'
    ) then
      raise exception 'An ended session cannot be restored as active.';
    end if;

    insert into public.venue_live_sessions(
      venue_id,id,name,session_status,state_schema_version,created_by,started_at,ended_at
    ) values (
      p_venue_id,session_id,session_name,session_status,1,p_actor,session_created,
      case when session_status='ended' then now() else null end
    )
    on conflict (venue_id,id) do update set
      name=excluded.name,
      session_status=excluded.session_status,
      ended_at=case when excluded.session_status='ended'
        then coalesce(public.venue_live_sessions.ended_at,now()) else null end,
      updated_at=now();
  end loop;
end;
$$;

-- convert_to() depends on the database encoding and is STABLE, not IMMUTABLE.
-- No generated columns, indexes, constraints, or immutable callers depend on
-- this helper; its callers are runtime PL/pgSQL operations.
alter function private.validate_wrenque_snapshot(jsonb) stable;

create or replace function public.capture_local_wrenque_backup(
  p_venue_id uuid,
  p_snapshot jsonb
)
returns table(batch_id uuid,source_sha256 text)
language plpgsql
security definer
set search_path=''
as $$
declare
  actor uuid := auth.uid();
  auth_session uuid := private.current_auth_session_id();
  snapshot_digest text;
begin
  if actor is null or auth_session is null or not private.is_verified_wrenque_session() then
    raise exception 'Verified account session required.';
  end if;
  if not private.can_operate_venue(p_venue_id) then
    raise exception 'Active Venue Admin membership required.';
  end if;

  perform private.validate_wrenque_snapshot(p_snapshot);
  snapshot_digest := encode(extensions.digest(convert_to(p_snapshot::text,'UTF8'),'sha256'),'hex');

  -- The unique index remains the idempotency arbiter. Handling its conflict in
  -- a nested block avoids PL/pgSQL confusing the OUT parameter source_sha256
  -- with the table column while retaining safe concurrent duplicate handling.
  begin
    insert into public.local_migration_batches(
      user_id,target_venue_id,source_format,source_schema_version,source_sha256,source_snapshot
    ) values (
      actor,p_venue_id,'wrenque-localstorage-v1',1,snapshot_digest,p_snapshot
    );
  exception when unique_violation then
    if not exists (
      select 1
      from public.local_migration_batches as batch
      where batch.user_id = actor
        and batch.target_venue_id = p_venue_id
        and batch.source_format = 'wrenque-localstorage-v1'
        and batch.source_sha256 = snapshot_digest
    ) then
      raise;
    end if;
  end;

  select batch.id,batch.source_sha256
    into batch_id,source_sha256
  from public.local_migration_batches as batch
  where batch.user_id = actor
    and batch.target_venue_id = p_venue_id
    and batch.source_format = 'wrenque-localstorage-v1'
    and batch.source_sha256 = snapshot_digest;
  return next;
end;
$$;
