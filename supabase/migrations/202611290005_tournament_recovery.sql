create or replace function private.guard_tournament_play(before_play jsonb, after_play jsonb)
returns void language plpgsql stable set search_path='' as $$
declare audit_old jsonb:=coalesce(before_play->'audit','[]'); audit_new jsonb:=coalesce(after_play->'audit','[]');
  e jsonb; k text; prev jsonb; nxt jsonb; op text; stamp numeric;
  item record; old_record jsonb; changes integer:=0;
begin
  if audit_new is distinct from audit_old then
    if jsonb_typeof(audit_new) is distinct from 'array' or jsonb_array_length(audit_new)<>jsonb_array_length(audit_old)+1
       or (audit_new - (jsonb_array_length(audit_new)-1)) is distinct from audit_old then raise exception 'Audit history is append only.'; end if;
    e:=audit_new->-1; k:=e->>'match'; prev:=before_play->'records'->k; nxt:=after_play->'records'->k;
    if k is null or prev is null or e->'before' is distinct from prev or e->'after' is distinct from coalesce(nxt,'null'::jsonb)
      or (before_play-array['audit','records']) is distinct from (after_play-array['audit','records'])
      or ((before_play->'records')-k) is distinct from ((after_play->'records')-k)
      or coalesce(e->>'id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      or exists(select from jsonb_array_elements(audit_old) prior where prior->>'id'=e->>'id')
      or auth.uid() is null or e->>'actor' is distinct from auth.uid()::text
      or e->>'generation' is distinct from current_setting('wrenque.recovery_generation',true)
      or jsonb_typeof(e->'generation') is distinct from 'number'
      or jsonb_typeof(e->'reason') is distinct from 'string' or length(btrim(e->>'reason')) not between 1 and 500
      or jsonb_typeof(e->'explanation') is distinct from 'string' or length(e->>'explanation')>500
      or jsonb_typeof(e->'at') is distinct from 'number' then raise exception 'Invalid recovery audit.'; end if;
    stamp:=(e->>'at')::numeric;
    if trunc(stamp)<>stamp or stamp<greatest((prev->>'started')::numeric,(prev->>'finished')::numeric)
       or abs(stamp-extract(epoch from clock_timestamp())*1000)>300000 then raise exception 'Invalid recovery timestamp.'; end if;
    if nxt is null then
      op:='round_robin_cancel';
      if prev->>'status' is distinct from 'live' or e->>'reason' not in ('Incorrect match started','Incorrect court selected','Match interruption','Other')
        or (e->>'reason'='Other' and btrim(e->>'explanation')='') then raise exception 'Invalid cancellation.'; end if;
    else
      op:='round_robin_correct';
      if prev->>'status' is distinct from 'completed' or (prev-array['a','b','winner']) is distinct from (nxt-array['a','b','winner'])
        or (prev->'a'=nxt->'a' and prev->'b'=nxt->'b') then raise exception 'Invalid result correction.'; end if;
    end if;
    if current_setting('wrenque.recovery_operation',true) is distinct from op then raise exception 'Recovery operation required.'; end if;
    return;
  end if;
  if before_play is not distinct from after_play then return; end if;
  if before_play is null then
    if after_play->'records' is distinct from '{}'::jsonb then raise exception 'Configure rules before starting matches.'; end if;
    return;
  end if;
  if before_play->'rules' is distinct from after_play->'rules' or after_play is null then raise exception 'Tournament rules are locked.'; end if;
  for item in select key,value from jsonb_each(before_play->'records') loop
    if not ((after_play->'records') ? item.key) then raise exception 'Cannot remove an official match result.'; end if;
  end loop;
  for item in select key,value from jsonb_each(after_play->'records') loop
    old_record:=before_play->'records'->item.key;
    if old_record is not distinct from item.value then continue; end if;
    changes:=changes+1;
    if old_record is null then
      if exists(select from jsonb_array_elements(audit_old) event where event->>'match'=item.key and
        (event->'before'->>'started')::numeric >= (item.value->>'started')::numeric) then raise exception 'Execution generation reused.'; end if;
      if item.value->>'status' is distinct from 'live' then raise exception 'Scheduled match must start first.'; end if;
    elsif old_record->>'status' is distinct from 'live' or item.value->>'status' is distinct from 'completed'
      or old_record->'court' is distinct from item.value->'court' or old_record->'started' is distinct from item.value->'started' then
      raise exception 'Invalid match transition.';
    end if;
  end loop;
  if changes<>1 then raise exception 'Expected one official match operation.'; end if;
end; $$;
revoke all on function private.guard_tournament_play(jsonb,jsonb) from public,anon,authenticated;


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
  perform set_config('wrenque.recovery_operation',p_operation_type,true);
  perform set_config('wrenque.recovery_generation',p_controller_generation::text,true);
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


-- AFTER sees the actual operation chosen by INSERT ... ON CONFLICT UPDATE.
-- An exception still rolls back the entire fenced save.
drop trigger if exists venue_operational_state_tournament_team_identity on public.venue_operational_state;
create trigger venue_operational_state_tournament_team_identity after insert or update of snapshot on public.venue_operational_state
for each row execute function private.guard_tournament_team_identity();
