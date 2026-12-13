-- Prompt 7: permit only explicitly described incomplete scheduled games.
-- Normal queued games still require two distinct players on each team.

create or replace function private.validate_wrenque_queue_assignments(p_snapshot jsonb)
returns void
language plpgsql stable
set search_path = ''
as $$
declare
  session_record jsonb;
  game_record jsonb;
  match_record jsonb;
  slot_record jsonb;
  session_players text[];
  waiting_players text[];
  waiting_seen text[] := array[]::text[];
  reserved_players text[] := array[]::text[];
  live_players text[] := array[]::text[];
  game_ids text[] := array[]::text[];
  team_a text[];
  team_b text[];
  assigned text[];
  removed text[];
  slot_ids text[] := array[]::text[];
  game_id text;
  player_id text;
  slot_team text;
  slot_index integer;
  repair jsonb;
  slot_count integer;
  slot_a_count integer;
  slot_b_count integer;
  has_repair boolean;
begin
  for session_record in select value from jsonb_array_elements(p_snapshot->'sessions')
  loop
    if session_record ? 'queuedGames'
       and jsonb_typeof(session_record->'queuedGames') is distinct from 'array' then
      raise exception 'Snapshot contains an invalid scheduled-game list.';
    end if;
    if session_record ? 'waitingQueue'
       and jsonb_typeof(session_record->'waitingQueue') is distinct from 'array' then
      raise exception 'Snapshot contains an invalid Waiting Queue.';
    end if;
    if session_record ? 'matches'
       and jsonb_typeof(session_record->'matches') is distinct from 'array' then
      raise exception 'Snapshot contains an invalid match list.';
    end if;

    session_players := array(select jsonb_array_elements_text(coalesce(session_record->'playerIds','[]'::jsonb)));
    waiting_players := array(select jsonb_array_elements_text(coalesce(session_record->'waitingQueue','[]'::jsonb)));
    waiting_seen := array[]::text[];
    reserved_players := array[]::text[];
    live_players := array[]::text[];
    game_ids := array[]::text[];

    if exists (
      select 1 from jsonb_array_elements(coalesce(session_record->'waitingQueue','[]'::jsonb)) item
      where jsonb_typeof(item) is distinct from 'string' or btrim(item #>> '{}') = ''
    ) then raise exception 'Snapshot contains an invalid Waiting Queue player ID.'; end if;
    foreach player_id in array waiting_players loop
      if player_id = any(waiting_seen) then raise exception 'Snapshot contains a duplicate Waiting Queue player.'; end if;
      if not player_id = any(session_players) then raise exception 'Waiting Queue contains a player who is not checked into the session.'; end if;
      waiting_seen := array_append(waiting_seen, player_id);
    end loop;

    for game_record in select value from jsonb_array_elements(coalesce(session_record->'queuedGames','[]'::jsonb))
    loop
      if jsonb_typeof(game_record) is distinct from 'object'
         or coalesce(btrim(game_record->>'id'),'') = ''
         or (game_record ? 'sessionId' and game_record->>'sessionId' is distinct from session_record->>'id')
         or jsonb_typeof(game_record->'teamA') is distinct from 'array'
         or jsonb_typeof(game_record->'teamB') is distinct from 'array' then
        raise exception 'Snapshot contains an invalid scheduled game.';
      end if;
      game_id := game_record->>'id';
      if game_id = any(game_ids) then raise exception 'Snapshot contains duplicate scheduled-game IDs.'; end if;
      game_ids := array_append(game_ids, game_id);
      if exists (
        select 1 from jsonb_array_elements(game_record->'teamA') item
        where jsonb_typeof(item) is distinct from 'string' or btrim(item #>> '{}') = ''
      ) or exists (
        select 1 from jsonb_array_elements(game_record->'teamB') item
        where jsonb_typeof(item) is distinct from 'string' or btrim(item #>> '{}') = ''
      ) then raise exception 'Scheduled game contains an invalid player ID.'; end if;

      team_a := array(select jsonb_array_elements_text(game_record->'teamA'));
      team_b := array(select jsonb_array_elements_text(game_record->'teamB'));
      assigned := team_a || team_b;
      if cardinality(assigned) > 4 then raise exception 'Scheduled game contains more than four assigned players.'; end if;
      if cardinality(assigned) <> cardinality(array(select distinct ids.assigned_id from unnest(assigned) as ids(assigned_id))) then
        raise exception 'Scheduled game contains a player more than once.';
      end if;
      if exists(select 1 from unnest(assigned) as ids(assigned_id) where not (assigned_id = any(session_players))) then
        raise exception 'Scheduled game contains a player who is not checked into the session.';
      end if;
      if assigned && waiting_players then raise exception 'A player cannot be in Waiting Queue and a scheduled game at the same time.'; end if;
      if exists(select 1 from unnest(assigned) as ids(assigned_id) where assigned_id = any(reserved_players)) then
        raise exception 'A player cannot be reserved by multiple scheduled games.';
      end if;

      repair := game_record->'repair';
      has_repair := game_record ? 'repair' and repair is distinct from 'null'::jsonb;
      if not has_repair then
        if cardinality(team_a) <> 2 or cardinality(team_b) <> 2 or cardinality(assigned) <> 4 then
          raise exception 'A standard scheduled game must contain two players on each team.';
        end if;
      else
        if jsonb_typeof(repair) is distinct from 'object'
           or coalesce(repair->>'status','') not in ('incomplete','unresolved')
           or jsonb_typeof(repair->'vacancies') is distinct from 'array'
           or (repair ? 'removedPlayerIds' and jsonb_typeof(repair->'removedPlayerIds') is distinct from 'array')
           or (game_record ? 'kingQueenAssignmentId' and coalesce(game_record->>'kingQueenAssignmentId','') <> '') then
          raise exception 'Scheduled-game repair metadata is invalid.';
        end if;
        if repair ? 'removedPlayerIds' and exists (
          select 1 from jsonb_array_elements(repair->'removedPlayerIds') item
          where jsonb_typeof(item) is distinct from 'string' or btrim(item #>> '{}') = ''
        ) then raise exception 'Repair metadata contains an invalid removed-player ID.'; end if;
        removed := array(select jsonb_array_elements_text(coalesce(repair->'removedPlayerIds','[]'::jsonb)));
        if cardinality(removed) <> cardinality(array(select distinct ids.removed_id from unnest(removed) as ids(removed_id))) then
          raise exception 'Repair metadata contains duplicate removed-player IDs.';
        end if;

        slot_count := 0;
        slot_a_count := 0;
        slot_b_count := 0;
        slot_ids := array[]::text[];
        for slot_record in select value from jsonb_array_elements(repair->'vacancies')
        loop
          if jsonb_typeof(slot_record) is distinct from 'object'
             or coalesce(slot_record->>'team','') not in ('A','B')
             or coalesce(slot_record->>'index','') not in ('0','1') then
            raise exception 'Scheduled-game vacancy metadata is invalid.';
          end if;
          slot_team := slot_record->>'team';
          slot_index := (slot_record->>'index')::integer;
          player_id := slot_team || ':' || slot_index::text;
          if player_id = any(slot_ids) then raise exception 'Scheduled-game repair contains a duplicate vacancy.'; end if;
          slot_ids := array_append(slot_ids, player_id);
          slot_count := slot_count + 1;
          if slot_team = 'A' then slot_a_count := slot_a_count + 1; else slot_b_count := slot_b_count + 1; end if;
        end loop;
        if slot_count < 1 or slot_count > 4
           or cardinality(assigned) + slot_count <> 4
           or cardinality(team_a) + slot_a_count <> 2
           or cardinality(team_b) + slot_b_count <> 2 then
          raise exception 'Scheduled-game repair does not describe all open positions.';
        end if;
      end if;
      reserved_players := reserved_players || assigned;
    end loop;

    for match_record in
      select value from jsonb_array_elements(coalesce(session_record->'matches','[]'::jsonb))
      where value->>'status' = 'live'
    loop
      if jsonb_typeof(match_record->'teamA') is distinct from 'array'
         or jsonb_typeof(match_record->'teamB') is distinct from 'array' then
        raise exception 'A live match has an invalid team assignment.';
      end if;
      for player_id in
        select jsonb_array_elements_text(match_record->'teamA')
        union all
        select jsonb_array_elements_text(match_record->'teamB')
      loop
        if player_id = any(live_players) then raise exception 'A player cannot be assigned to multiple live matches.'; end if;
        if player_id = any(reserved_players) then raise exception 'A player cannot be live and reserved in a scheduled game.'; end if;
        if player_id = any(waiting_players) then raise exception 'A player cannot be live and in Waiting Queue.'; end if;
        live_players := array_append(live_players, player_id);
      end loop;
    end loop;
  end loop;
end;
$$;

revoke all on function private.validate_wrenque_queue_assignments(jsonb) from public, anon, authenticated;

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
end;
$$;

revoke all on function private.validate_wrenque_snapshot(jsonb) from public, anon, authenticated;
