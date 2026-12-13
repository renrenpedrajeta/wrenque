-- Prompt 02B: validate fixed tournament team registration in authoritative
-- venue snapshots. Existing schemaVersion 1 registration markers remain valid.
create or replace function private.validate_wrenque_tournament_teams(p_snapshot jsonb)
returns void
language plpgsql stable
set search_path = ''
as $$
declare
  session_record jsonb;
  tournament_record jsonb;
  team_record jsonb;
  player_ids jsonb;
  player_id text;
  team_id text;
  team_number integer;
  next_team_number integer;
  seen_team_ids text[];
  seen_team_numbers integer[];
  seen_player_ids text[];
  greatest_team_number integer;
begin
  for session_record in select value from jsonb_array_elements(p_snapshot->'sessions') loop
    tournament_record := session_record->'tournament';
    if tournament_record is null or jsonb_typeof(tournament_record) = 'null' then
      continue;
    end if;
    if jsonb_typeof(tournament_record) is distinct from 'object'
       or tournament_record->>'lifecycle' is distinct from 'registration' then
      raise exception 'Tournament state is invalid.';
    end if;

    -- Prompt 02A's persisted state had no team collection. It remains a valid
    -- legacy registration state and is upgraded by the application sanitizer.
    if tournament_record->>'schemaVersion' = '1' then
      continue;
    end if;
    if tournament_record->>'schemaVersion' is distinct from '2'
       or jsonb_typeof(tournament_record->'teams') is distinct from 'array'
       or coalesce(tournament_record->>'nextTeamNumber','') !~ '^[1-9][0-9]{0,8}$' then
      raise exception 'Tournament team registration state is invalid.';
    end if;

    seen_team_ids := array[]::text[];
    seen_team_numbers := array[]::integer[];
    seen_player_ids := array[]::text[];
    greatest_team_number := 0;

    for team_record in select value from jsonb_array_elements(tournament_record->'teams') loop
      if jsonb_typeof(team_record) is distinct from 'object'
         or coalesce(team_record->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         or coalesce(team_record->>'teamNumber','') !~ '^[1-9][0-9]{0,8}$'
         or jsonb_typeof(team_record->'playerIds') is distinct from 'array' then
        raise exception 'Tournament team record is invalid.';
      end if;
      player_ids := team_record->'playerIds';
      if jsonb_array_length(player_ids) <> 2
         or jsonb_typeof(player_ids->0) is distinct from 'string'
         or jsonb_typeof(player_ids->1) is distinct from 'string' then
        raise exception 'A tournament team must contain exactly two players.';
      end if;
      if team_record ? 'name' and (jsonb_typeof(team_record->'name') is distinct from 'string'
          or length(team_record->>'name') > 60) then
        raise exception 'Tournament team name is invalid.';
      end if;

      team_id := team_record->>'id';
      team_number := (team_record->>'teamNumber')::integer;
      if team_id = any(seen_team_ids) or team_number = any(seen_team_numbers) then
        raise exception 'Tournament team IDs and numbers must be unique.';
      end if;
      seen_team_ids := array_append(seen_team_ids, team_id);
      seen_team_numbers := array_append(seen_team_numbers, team_number);
      greatest_team_number := greatest(greatest_team_number, team_number);

      for player_id in select jsonb_array_elements_text(player_ids) loop
        if player_id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
           or player_id = any(seen_player_ids) then
          raise exception 'Tournament players must have unique valid IDs across teams.';
        end if;
        if not exists (
          select 1 from jsonb_array_elements(p_snapshot->'players') player
          where player->>'id' = player_id
        ) then
          raise exception 'Tournament team references a player outside this venue snapshot.';
        end if;
        seen_player_ids := array_append(seen_player_ids, player_id);
      end loop;
    end loop;

    next_team_number := (tournament_record->>'nextTeamNumber')::integer;
    if next_team_number <= greatest_team_number then
      raise exception 'Next tournament team number must be greater than registered team numbers.';
    end if;
  end loop;
end;
$$;

revoke all on function private.validate_wrenque_tournament_teams(jsonb) from public, anon, authenticated;

create or replace function private.assert_tournament_team_identity_stable(p_previous jsonb, p_next jsonb)
returns void
language plpgsql stable
set search_path = ''
as $$
declare
  previous_session jsonb;
  next_session jsonb;
  previous_tournament jsonb;
  next_tournament jsonb;
  previous_team jsonb;
  next_team jsonb;
  previous_next_number numeric;
  previous_max_number integer;
begin
  for previous_session in select value from jsonb_array_elements(p_previous->'sessions') loop
    previous_tournament := previous_session->'tournament';
    if jsonb_typeof(previous_tournament) is distinct from 'object'
       or previous_tournament->>'schemaVersion' <> '2' then
      continue;
    end if;
    select value into next_session
    from jsonb_array_elements(p_next->'sessions')
    where value->>'id' = previous_session->>'id';
    if next_session is null then
      raise exception 'A tournament registration session cannot be removed from the venue snapshot.';
    end if;
    next_tournament := next_session->'tournament';
    if jsonb_typeof(next_tournament) is distinct from 'object'
       or next_tournament->>'schemaVersion' <> '2'
       or next_tournament->>'lifecycle' is distinct from 'registration' then
      raise exception 'Tournament Registration state cannot be removed or advanced in this phase.';
    end if;
    previous_next_number := (previous_tournament->>'nextTeamNumber')::numeric;
    previous_max_number := 0;
    for previous_team in select value from jsonb_array_elements(previous_tournament->'teams') loop
      previous_max_number := greatest(previous_max_number, (previous_team->>'teamNumber')::integer);
      select value into next_team
      from jsonb_array_elements(next_tournament->'teams')
      where value->>'id' = previous_team->>'id';
      if next_team is not null and next_team->>'teamNumber' is distinct from previous_team->>'teamNumber' then
        raise exception 'An existing tournament team ID and number cannot be changed.';
      end if;
      if exists (
        select 1 from jsonb_array_elements(next_tournament->'teams') candidate
        where candidate->>'teamNumber' = previous_team->>'teamNumber'
          and candidate->>'id' <> previous_team->>'id'
      ) then
        raise exception 'A removed tournament team number cannot be reused.';
      end if;
    end loop;
    if (next_tournament->>'nextTeamNumber')::numeric < previous_next_number then
      raise exception 'The next tournament team number cannot move backwards.';
    end if;
    for next_team in select value from jsonb_array_elements(next_tournament->'teams') loop
      if not exists (
        select 1 from jsonb_array_elements(previous_tournament->'teams') prior
        where prior->>'id' = next_team->>'id'
      ) and (next_team->>'teamNumber')::integer < previous_next_number then
        raise exception 'A new tournament team must use the next available team number.';
      end if;
    end loop;
  end loop;
end;
$$;

revoke all on function private.assert_tournament_team_identity_stable(jsonb,jsonb) from public, anon, authenticated;

create or replace function private.guard_tournament_team_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.snapshot is not null and new.snapshot is not null then
    perform private.assert_tournament_team_identity_stable(old.snapshot, new.snapshot);
  end if;
  return new;
end;
$$;

revoke all on function private.guard_tournament_team_identity() from public, anon, authenticated;
drop trigger if exists venue_operational_state_tournament_team_identity on public.venue_operational_state;
create trigger venue_operational_state_tournament_team_identity
before update of snapshot on public.venue_operational_state
for each row execute function private.guard_tournament_team_identity();

create or replace function private.validate_wrenque_snapshot(p_snapshot jsonb)
returns void
language plpgsql stable
set search_path = ''
as $$
declare active_count integer; active_id text;
begin
  if jsonb_typeof(p_snapshot) is distinct from 'object'
     or jsonb_typeof(p_snapshot->'players') is distinct from 'array'
     or jsonb_typeof(p_snapshot->'sessions') is distinct from 'array'
     or not (p_snapshot ? 'activeSessionId') then
    raise exception 'Snapshot format is invalid.';
  end if;
  if octet_length(convert_to(p_snapshot::text,'UTF8')) > 5000000 then
    raise exception 'Snapshot exceeds the 5 MB limit.';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_snapshot->'players') p
    where jsonb_typeof(p) <> 'object'
       or coalesce(p->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(btrim(p->>'name'),'') = ''
  ) then raise exception 'Snapshot contains an invalid player record.'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_snapshot->'sessions') s
    where jsonb_typeof(s) <> 'object'
       or coalesce(s->>'id','') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or coalesce(s->>'status','') not in ('active','ended')
       or jsonb_typeof(s->'playerIds') is distinct from 'array'
       or jsonb_typeof(s->'waitingQueue') is distinct from 'array'
  ) then raise exception 'Snapshot contains an invalid session record.'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_snapshot->'players') p
    group by lower(btrim(p->>'name')) having count(*) > 1
  ) then raise exception 'Snapshot contains duplicate player names; review before migration.'; end if;
  if exists (
    select 1 from jsonb_array_elements(p_snapshot->'players') p
    group by p->>'id' having count(*) > 1
  ) or exists (
    select 1 from jsonb_array_elements(p_snapshot->'sessions') s
    group by s->>'id' having count(*) > 1
  ) then raise exception 'Snapshot contains duplicate stable IDs; review before migration.'; end if;
  select count(*), max(s->>'id') filter (where s->>'status' = 'active')
    into active_count, active_id from jsonb_array_elements(p_snapshot->'sessions') s
    where s->>'status' = 'active';
  if active_count > 1 then raise exception 'Snapshot contains multiple active sessions.'; end if;
  if (p_snapshot->>'activeSessionId') is distinct from active_id then
    raise exception 'Active session pointer does not match the session records.';
  end if;
  perform private.validate_wrenque_queue_assignments(p_snapshot);
  perform private.validate_wrenque_tournament_teams(p_snapshot);
end;
$$;

revoke all on function private.validate_wrenque_snapshot(jsonb) from public, anon, authenticated;
