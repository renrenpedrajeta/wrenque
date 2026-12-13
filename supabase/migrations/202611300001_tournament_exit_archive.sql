-- Depends on 202611290005: the fenced save supplies the authenticated operation and generation.
create or replace function private.guard_tournament_team_identity()
returns trigger language plpgsql security definer set search_path='' as $$
declare
  previous jsonb;
  next_state jsonb := new.snapshot;
  ending boolean := coalesce(current_setting('wrenque.recovery_operation',true)='round_robin_end',false);
  prior record;
  next_session jsonb;
  t jsonb;
  history jsonb;
  entry jsonb;
  stamp numeric;
  finished integer;
  occupied integer;
  canceled jsonb;
  generation bigint;
  expected jsonb;
begin
  if tg_op='UPDATE' then previous:=old.snapshot; end if;
  if ending then
    select value, ordinality-1 as idx into strict prior
    from jsonb_array_elements(previous->'sessions') with ordinality
    where value->>'id'=previous->>'activeSessionId' and value->>'status'='active';
    t:=prior.value->'tournament';
    if t->>'lifecycle' is distinct from 'round-robin' then raise exception 'No official tournament to end.'; end if;
    next_session:=next_state->'sessions'->(prior.idx::int);
    entry:=next_session->'tournamentArchives'->-1;
    history:=coalesce(prior.value->'tournamentArchives','[]'::jsonb);
    if exists(select from jsonb_array_elements(history) a where a#>>'{termination,tournamentId}'=t#>>'{schedule,id}') then
      raise exception 'Tournament already archived.';
    end if;
    generation:=nullif(current_setting('wrenque.recovery_generation',true),'')::bigint;
    stamp:=(entry#>>'{termination,at}')::numeric;
    if auth.uid() is null or generation is null or stamp is null or trunc(stamp)<>stamp or
       abs(stamp-extract(epoch from clock_timestamp())*1000)>600000 then raise exception 'Invalid termination context.'; end if;
    with games as (
      select t#>>'{schedule,id}' || '/' || r.n || '/' || g.n as id,r.n as round_no,g.n as game_no
      from jsonb_array_elements(t#>'{schedule,rounds}') with ordinality r(v,n)
      cross join lateral jsonb_array_elements(r.v->'games') with ordinality g(v,n)
    ), statuses as (select *,t->'play'->'records'->id->>'status' as status from games)
    select count(*) filter(where status='completed'),count(*) filter(where status='live'),
      coalesce(jsonb_agg(id order by round_no,game_no) filter(where status is distinct from 'completed'),'[]'::jsonb)
    into finished,occupied,canceled from statuses;
    expected:=jsonb_build_object('name',prior.value->'name','courtCount',prior.value->'courtCount','tournament',t,'canceledMatchIds',canceled,
      'termination',jsonb_build_object('tournamentId',t#>>'{schedule,id}','from','round-robin',
        'lifecycle',case when jsonb_array_length(canceled)=0 then 'completed' else 'force-ended' end,
        'completed',finished,'live',occupied,'remaining',jsonb_array_length(canceled)-occupied,
        'actor',auth.uid(),'venue',new.venue_id,'generation',generation,'at',stamp));
    -- Compare the entire proposed snapshot, including every unrelated session and queue.
    if next_state is distinct from jsonb_set(previous,array['sessions',prior.idx::text],
      (prior.value-'tournament') || jsonb_build_object('tournamentArchives',history || jsonb_build_array(expected))) then
      raise exception 'Invalid tournament termination or archive.';
    end if;
  else
    for prior in select value from jsonb_array_elements(previous->'sessions') where value ? 'tournamentArchives' loop
      select value into next_session from jsonb_array_elements(next_state->'sessions') where value->>'id'=prior.value->>'id';
      if next_session->'tournamentArchives' is distinct from prior.value->'tournamentArchives' then raise exception 'Tournament archives are immutable.'; end if;
    end loop;
    for next_session in select value from jsonb_array_elements(next_state->'sessions') where value ? 'tournamentArchives' loop
      select value->'tournamentArchives' into history from jsonb_array_elements(previous->'sessions') where value->>'id'=next_session->>'id';
      if history is distinct from next_session->'tournamentArchives' or exists(select from jsonb_array_elements(history) a
        where a#>>'{termination,tournamentId}'=next_session#>>'{tournament,schedule,id}') then raise exception 'Invalid tournament archive or reused schedule.'; end if;
    end loop;
    perform private.assert_tournament_team_identity_stable(previous,next_state);
  end if;
  return new;
end; $$;

create function public.end_venue_tournament(
  p_venue_id uuid,p_expected_version bigint,p_idempotency_key uuid,
  p_operation_type text,p_snapshot jsonb,p_controller_generation bigint
) returns bigint language plpgsql security invoker set search_path='' as $$
begin
  if p_operation_type is distinct from 'round_robin_end' then raise exception 'Invalid tournament operation.'; end if;
  return public.save_venue_operational_state(p_venue_id,p_expected_version,p_idempotency_key,
    p_operation_type,p_snapshot,p_controller_generation);
end; $$;
revoke all on function public.end_venue_tournament(uuid,bigint,uuid,text,jsonb,bigint) from public,anon;
grant execute on function public.end_venue_tournament(uuid,bigint,uuid,text,jsonb,bigint) to authenticated;
