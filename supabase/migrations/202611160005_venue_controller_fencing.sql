-- Prompt 5: one authenticated controller session per venue.
-- The application release gate remains OFF until end-to-end verification.
insert into public.wrenque_release_flags(flag_key,enabled)
values ('controller_enforcement',false)
on conflict (flag_key) do nothing;

alter table public.venue_controller_ownership
  add column if not exists owner_provider_session_id uuid
    references public.user_sessions(provider_session_id) on delete restrict;

create index if not exists venue_controller_active_session_idx
  on public.venue_controller_ownership(owner_provider_session_id)
  where released_at is null;

create or replace function private.assert_no_ending_with_unresolved_games(p_snapshot jsonb)
returns void language plpgsql immutable set search_path=''
as $$
declare ended_session jsonb;
begin
  for ended_session in select value from jsonb_array_elements(p_snapshot->'sessions') where value->>'status'='ended' loop
    if exists(select 1 from jsonb_array_elements(coalesce(ended_session->'matches','[]'::jsonb)) m where m->>'status'='live')
      or jsonb_array_length(coalesce(ended_session->'queuedGames','[]'::jsonb))>0 then
      raise exception 'A session with a live match or queued game cannot be ended.';
    end if;
  end loop;
end;
$$;
revoke all on function private.assert_no_ending_with_unresolved_games(jsonb) from public,anon,authenticated;

create or replace function public.venue_controller_status(p_venue_id uuid)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=auth.uid(); auth_session uuid:=private.current_auth_session_id(); controller public.venue_controller_ownership%rowtype;
begin
  if actor is null or auth_session is null or not private.is_verified_wrenque_session()
    or not private.can_operate_venue(p_venue_id) then raise exception 'Verified Venue Admin session required.'; end if;
  if not exists(select 1 from public.wrenque_release_flags where flag_key='controller_enforcement' and enabled)
    or not exists(select 1 from public.wrenque_release_flags where flag_key='server_persistence' and enabled) then
    return jsonb_build_object('status','disabled');
  end if;
  select * into controller from public.venue_controller_ownership where venue_id=p_venue_id;
  if not found or controller.released_at is not null or controller.lease_expires_at<=now() then
    return jsonb_build_object('status','available');
  end if;
  return jsonb_build_object(
    'status',case when controller.owner_provider_session_id=auth_session then 'owned' else 'controlled_elsewhere' end,
    'generation',controller.generation,
    'leaseExpiresAt',controller.lease_expires_at,
    'ownedByCurrentSession',controller.owner_provider_session_id=auth_session
  );
end;
$$;

create or replace function public.acquire_venue_controller(p_venue_id uuid,p_confirm_takeover boolean default false)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare actor uuid:=auth.uid(); auth_session uuid:=private.current_auth_session_id(); controller public.venue_controller_ownership%rowtype; next_generation bigint;
begin
  if actor is null or auth_session is null or not private.is_verified_wrenque_session()
    or not private.can_operate_venue(p_venue_id) then raise exception 'Verified Venue Admin session required.'; end if;
  if not exists(select 1 from public.wrenque_release_flags where flag_key='controller_enforcement' and enabled)
    or not exists(select 1 from public.wrenque_release_flags where flag_key='server_persistence' and enabled) then raise exception 'Controller and server persistence release gates must both be enabled.'; end if;
  perform 1 from public.venues where id=p_venue_id and venue_status='active' for update;
  if not found then raise exception 'Venue is unavailable.'; end if;
  perform 1 from public.user_sessions where provider_session_id=auth_session and user_id=actor
    and revoked_at is null and expires_at>now() for share;
  if not found then raise exception 'Authenticated device session was revoked.'; end if;
  if not private.can_operate_venue(p_venue_id) then raise exception 'Venue membership is no longer active.'; end if;

  select * into controller from public.venue_controller_ownership where venue_id=p_venue_id for update;
  if found and controller.released_at is null and controller.lease_expires_at>now() then
    if controller.owner_provider_session_id=auth_session and controller.owner_user_id=actor then
      update public.venue_controller_ownership set lease_expires_at=now()+interval '45 seconds',updated_at=now()
        where venue_id=p_venue_id;
      return jsonb_build_object('status','owned','generation',controller.generation,'leaseExpiresAt',now()+interval '45 seconds');
    end if;
    if p_confirm_takeover is not true then
      return jsonb_build_object('status','takeover_confirmation_required','generation',controller.generation,'leaseExpiresAt',controller.lease_expires_at);
    end if;
  end if;

  next_generation:=case when found then controller.generation+1 else 1 end;
  insert into public.venue_controller_ownership(venue_id,owner_user_id,owner_role,generation,owner_provider_session_id,claimed_at,lease_expires_at,released_at,updated_at)
    values(p_venue_id,actor,'venue_admin',next_generation,auth_session,now(),now()+interval '45 seconds',null,now())
  on conflict (venue_id) do update set owner_user_id=excluded.owner_user_id,owner_role=excluded.owner_role,
    generation=excluded.generation,owner_provider_session_id=excluded.owner_provider_session_id,
    claimed_at=excluded.claimed_at,lease_expires_at=excluded.lease_expires_at,released_at=null,updated_at=now();
  insert into public.security_audit_events(actor_user_id,venue_id,event_type,target_type,target_id,details)
    values(actor,p_venue_id,case when found and controller.released_at is null and controller.lease_expires_at>now()
      then 'venue.controller.transferred' else 'venue.controller.acquired' end,'controller',p_venue_id::text,
      jsonb_build_object('generation',next_generation,'prior_generation',case when found then controller.generation else null end));
  return jsonb_build_object('status','owned','generation',next_generation,'leaseExpiresAt',now()+interval '45 seconds');
end;
$$;

create or replace function public.renew_venue_controller(p_venue_id uuid,p_generation bigint)
returns timestamptz language plpgsql security definer set search_path=''
as $$
declare actor uuid:=auth.uid(); auth_session uuid:=private.current_auth_session_id(); renewed_until timestamptz;
begin
  if actor is null or auth_session is null or not private.is_verified_wrenque_session() or not private.can_operate_venue(p_venue_id) then
    raise exception 'Verified Venue Admin session required.';
  end if;
  if not exists(select 1 from public.wrenque_release_flags where flag_key='controller_enforcement' and enabled)
    or not exists(select 1 from public.wrenque_release_flags where flag_key='server_persistence' and enabled) then raise exception 'Controller and server persistence release gates must both be enabled.'; end if;
  perform 1 from public.venues where id=p_venue_id and venue_status='active' for update;
  if not found then raise exception 'Venue is unavailable.'; end if;
  perform 1 from public.user_sessions where provider_session_id=auth_session and user_id=actor
    and revoked_at is null and expires_at>now() for share;
  if not found or not private.can_operate_venue(p_venue_id) then raise exception 'Device session or venue membership is no longer active.'; end if;
  update public.venue_controller_ownership set lease_expires_at=now()+interval '45 seconds',updated_at=now()
    where venue_id=p_venue_id and owner_user_id=actor and owner_provider_session_id=auth_session
      and generation=p_generation and released_at is null and lease_expires_at>now()
    returning lease_expires_at into renewed_until;
  if renewed_until is null then raise exception 'Control was transferred or expired.'; end if;
  return renewed_until;
end;
$$;

create or replace function public.release_venue_controller(p_venue_id uuid,p_generation bigint)
returns boolean language plpgsql security definer set search_path=''
as $$
declare actor uuid:=auth.uid(); auth_session uuid:=private.current_auth_session_id();
begin
  if actor is null or auth_session is null or not private.is_verified_wrenque_session() or not private.can_operate_venue(p_venue_id) then
    raise exception 'Verified Venue Admin session required.';
  end if;
  if not exists(select 1 from public.wrenque_release_flags where flag_key='controller_enforcement' and enabled)
    or not exists(select 1 from public.wrenque_release_flags where flag_key='server_persistence' and enabled) then raise exception 'Controller and server persistence release gates must both be enabled.'; end if;
  perform 1 from public.venues where id=p_venue_id and venue_status='active' for update;
  if not found then raise exception 'Venue is unavailable.'; end if;
  perform 1 from public.user_sessions where provider_session_id=auth_session and user_id=actor
    and revoked_at is null and expires_at>now() for share;
  if not found or not private.can_operate_venue(p_venue_id) then raise exception 'Device session or venue membership is no longer active.'; end if;
  update public.venue_controller_ownership set released_at=now(),lease_expires_at=now(),updated_at=now()
    where venue_id=p_venue_id and owner_user_id=actor and owner_provider_session_id=auth_session
      and generation=p_generation and released_at is null;
  return found;
end;
$$;

-- Fence every snapshot write by the exact provider session as well as the
-- monotonic generation. An idempotent retry from an old controller is rejected.
create or replace function public.save_venue_operational_state(
  p_venue_id uuid,p_expected_version bigint,p_idempotency_key uuid,
  p_operation_type text,p_snapshot jsonb,p_controller_generation bigint
) returns bigint language plpgsql security definer set search_path=''
as $$
declare actor uuid:=auth.uid(); auth_session uuid:=private.current_auth_session_id(); current_version bigint:=0; new_version bigint;
  existing_op public.venue_state_operations%rowtype; snapshot_digest text;
begin
  if actor is null or auth_session is null or not private.is_verified_wrenque_session() then raise exception 'Verified account session required.'; end if;
  if not private.can_operate_venue(p_venue_id) then raise exception 'Active Venue Admin membership required.'; end if;
  if not exists(select 1 from public.wrenque_release_flags where flag_key='server_persistence' and enabled) then raise exception 'Server persistence release gate is disabled.'; end if;
  if p_expected_version<0 or p_idempotency_key is null or length(btrim(p_operation_type)) not between 1 and 80 then raise exception 'Invalid state operation.'; end if;
  perform 1 from public.venues where id=p_venue_id and venue_status='active' for update;
  if not found then raise exception 'Venue is unavailable.'; end if;
  perform 1 from public.user_sessions where provider_session_id=auth_session and user_id=actor
    and revoked_at is null and expires_at>now() for share;
  if not found then raise exception 'Authenticated device session was revoked.'; end if;
  if not private.can_operate_venue(p_venue_id) then raise exception 'Venue membership is no longer active.'; end if;
  -- Lock the same venue row used by takeover before checking the controller.
  -- This serializes a pending write against transfer and prevents a request
  -- that checked the old generation before takeover from committing after it.
  if not exists(select 1 from public.venue_controller_ownership c where c.venue_id=p_venue_id and c.owner_user_id=actor
    and c.owner_provider_session_id=auth_session and c.generation=p_controller_generation
    and c.released_at is null and c.lease_expires_at>now()) then raise exception 'Active venue controller session and generation required.'; end if;
  perform private.validate_wrenque_snapshot(p_snapshot);
  perform private.assert_no_ending_with_unresolved_games(p_snapshot);
  snapshot_digest:=encode(extensions.digest(convert_to(p_snapshot::text,'UTF8'),'sha256'),'hex');
  select * into existing_op from public.venue_state_operations where venue_id=p_venue_id and idempotency_key=p_idempotency_key;
  if found then
    if existing_op.actor_user_id<>actor or existing_op.payload_sha256<>snapshot_digest or existing_op.operation_type<>p_operation_type then raise exception 'Idempotency key was reused with different data.'; end if;
    return existing_op.resulting_state_version;
  end if;
  select state_version into current_version from public.venue_operational_state where venue_id=p_venue_id for update;
  current_version:=coalesce(current_version,0);
  if current_version<>p_expected_version then raise exception 'State version conflict; reload authoritative venue data.'; end if;
  new_version:=current_version+1;
  perform private.sync_venue_session_metadata(p_venue_id,p_snapshot,actor);
  insert into public.venue_operational_state(venue_id,state_schema_version,state_version,snapshot,snapshot_sha256,updated_by,updated_at)
    values(p_venue_id,1,new_version,p_snapshot,snapshot_digest,actor,now())
  on conflict (venue_id) do update set state_schema_version=1,state_version=new_version,snapshot=p_snapshot,snapshot_sha256=snapshot_digest,updated_by=actor,updated_at=now();
  insert into public.venue_state_operations(venue_id,idempotency_key,operation_type,resulting_state_version,payload_sha256,actor_user_id)
    values(p_venue_id,p_idempotency_key,p_operation_type,new_version,snapshot_digest,actor);
  insert into public.security_audit_events(actor_user_id,venue_id,event_type,target_type,target_id,details)
    values(actor,p_venue_id,'venue.state.saved','operational_state',p_venue_id::text,jsonb_build_object('state_version',new_version,'operation_type',p_operation_type,'controller_generation',p_controller_generation));
  return new_version;
end;
$$;

-- Imports are operational mutations too: require active control before import.
create or replace function public.import_local_wrenque_backup(
  p_batch_id uuid,p_expected_version bigint,p_confirm_existing boolean,p_idempotency_key uuid,p_merged_snapshot jsonb
) returns bigint language plpgsql security definer set search_path=''
as $$
declare actor uuid:=auth.uid(); auth_session uuid:=private.current_auth_session_id(); batch public.local_migration_batches%rowtype; target_venue_id uuid;
  current_version bigint:=0; current_snapshot jsonb; new_version bigint; snapshot_digest text; existing_op public.venue_state_operations%rowtype; active_session text;
begin
  if actor is null or auth_session is null or not private.is_verified_wrenque_session() then raise exception 'Verified account session required.'; end if;
  select b.target_venue_id into target_venue_id from public.local_migration_batches b where b.id=p_batch_id and b.user_id=actor;
  if not found or target_venue_id is null then raise exception 'Backup batch is unavailable.'; end if;
  if not exists(select 1 from public.wrenque_release_flags where flag_key='controller_enforcement' and enabled)
    or not exists(select 1 from public.wrenque_release_flags where flag_key='server_persistence' and enabled) then raise exception 'Controller and server persistence release gates must both be enabled.'; end if;
  perform 1 from public.venues where id=target_venue_id and venue_status='active' for update;
  if not found then raise exception 'Venue is unavailable.'; end if;
  perform 1 from public.user_sessions where provider_session_id=auth_session and user_id=actor
    and revoked_at is null and expires_at>now() for share;
  if not found then raise exception 'Authenticated device session was revoked.'; end if;
  if not private.can_operate_venue(target_venue_id) then raise exception 'Venue membership is no longer active.'; end if;
  select * into batch from public.local_migration_batches where id=p_batch_id and user_id=actor for update;
  if not found or batch.target_venue_id is distinct from target_venue_id or batch.source_format<>'wrenque-localstorage-v1' then raise exception 'Backup batch is unavailable.'; end if;
  perform private.validate_wrenque_snapshot(p_merged_snapshot);
  perform private.assert_no_ending_with_unresolved_games(p_merged_snapshot);
  snapshot_digest:=encode(extensions.digest(convert_to(p_merged_snapshot::text,'UTF8'),'sha256'),'hex');
  if not exists(select 1 from public.venue_controller_ownership c where c.venue_id=batch.target_venue_id and c.owner_user_id=actor
    and c.owner_provider_session_id=auth_session and c.released_at is null and c.lease_expires_at>now()) then raise exception 'Active venue controller required for import.'; end if;
  if batch.migration_status='imported' then return coalesce((batch.validation_report->>'state_version')::bigint,0); end if;
  select * into existing_op from public.venue_state_operations where venue_id=batch.target_venue_id and idempotency_key=p_idempotency_key;
  if found then
    if existing_op.actor_user_id<>actor or existing_op.operation_type<>'localstorage_import' or existing_op.payload_sha256<>snapshot_digest then raise exception 'Idempotency key was reused with different data.'; end if;
    return existing_op.resulting_state_version;
  end if;
  select state_version,snapshot into current_version,current_snapshot from public.venue_operational_state where venue_id=batch.target_venue_id for update;
  current_version:=coalesce(current_version,0);
  if current_version<>p_expected_version then raise exception 'Server state changed after review; reload and review the migration again.'; end if;
  if (current_version>0 or exists(select 1 from public.venue_live_sessions where venue_id=batch.target_venue_id) or exists(select 1 from public.venue_live_state where venue_id=batch.target_venue_id) or exists(select 1 from public.venue_live_operations where venue_id=batch.target_venue_id)) and p_confirm_existing is not true then raise exception 'Existing server data requires explicit operator confirmation.'; end if;
  if current_version=0 and (exists(select 1 from public.venue_live_sessions where venue_id=batch.target_venue_id) or exists(select 1 from public.venue_live_state where venue_id=batch.target_venue_id) or exists(select 1 from public.venue_live_operations where venue_id=batch.target_venue_id)) then raise exception 'Legacy server session data exists without a complete operational snapshot; manually reconcile before import.'; end if;
  if exists(select 1 from public.venue_live_state where venue_id=batch.target_venue_id) or exists(select 1 from public.venue_live_operations where venue_id=batch.target_venue_id) then raise exception 'Legacy server session states or operations require manual reconciliation before import.'; end if;
  if current_version>0 and exists(select 1 from public.venue_live_sessions s where s.venue_id=batch.target_venue_id and not exists(select 1 from jsonb_array_elements(current_snapshot->'sessions') c where c->>'id'=s.id::text)) then raise exception 'Server session metadata is missing from the authoritative snapshot; manual reconciliation is required.'; end if;
  if current_version>0 then perform private.assert_migration_preserves_records(current_snapshot,batch.source_snapshot,p_merged_snapshot);
  else
    if p_merged_snapshot is distinct from batch.source_snapshot then raise exception 'First import must exactly match the captured backup.'; end if;
    perform private.assert_migration_preserves_records('{}'::jsonb,batch.source_snapshot,p_merged_snapshot);
  end if;
  new_version:=current_version+1;
  perform private.sync_venue_session_metadata(batch.target_venue_id,p_merged_snapshot,actor);
  insert into public.venue_operational_state(venue_id,state_schema_version,state_version,snapshot,snapshot_sha256,updated_by,updated_at)
    values(batch.target_venue_id,1,new_version,p_merged_snapshot,snapshot_digest,actor,now())
  on conflict (venue_id) do update set state_schema_version=1,state_version=new_version,snapshot=p_merged_snapshot,snapshot_sha256=snapshot_digest,updated_by=actor,updated_at=now();
  insert into public.venue_state_operations(venue_id,idempotency_key,operation_type,resulting_state_version,payload_sha256,actor_user_id)
    values(batch.target_venue_id,p_idempotency_key,'localstorage_import',new_version,snapshot_digest,actor);
  active_session:=p_merged_snapshot->>'activeSessionId';
  update public.local_migration_batches set migration_status='imported',imported_at=now(),target_live_session_id=active_session::uuid,validation_report=jsonb_build_object('result','imported','state_version',new_version) where id=batch.id;
  insert into public.security_audit_events(actor_user_id,venue_id,event_type,target_type,target_id,details)
    values(actor,batch.target_venue_id,'venue.localstorage.imported','migration_batch',batch.id::text,jsonb_build_object('state_version',new_version,'source_sha256',batch.source_sha256,'confirmed_existing_data',current_version>0));
  return new_version;
end;
$$;

revoke all on function public.venue_controller_status(uuid) from public,anon;
revoke all on function public.acquire_venue_controller(uuid,boolean) from public,anon;
revoke all on function public.renew_venue_controller(uuid,bigint) from public,anon;
revoke all on function public.release_venue_controller(uuid,bigint) from public,anon;
grant execute on function public.venue_controller_status(uuid) to authenticated;
grant execute on function public.acquire_venue_controller(uuid,boolean) to authenticated;
grant execute on function public.renew_venue_controller(uuid,bigint) to authenticated;
grant execute on function public.release_venue_controller(uuid,bigint) to authenticated;
grant execute on function public.save_venue_operational_state(uuid,bigint,uuid,text,jsonb,bigint) to authenticated;
grant execute on function public.import_local_wrenque_backup(uuid,bigint,boolean,uuid,jsonb) to authenticated;
