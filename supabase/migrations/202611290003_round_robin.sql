create or replace function private.validate_circle_schedule(s jsonb, ids text[]) returns void
language plpgsql immutable set search_path='' as $$
declare n int := cardinality(ids); size int := n + n%2; r int; i int; a text; b text; bye text; g int; rnd jsonb; j int;
begin
  if n < 4 or coalesce(s->>'id','') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
     or jsonb_array_length(s->'rounds') is distinct from size-1 then raise exception 'Invalid official schedule.'; end if;
  for r in 0..size-2 loop
    rnd := s->'rounds'->r; bye := null; g := 0;
    for i in 0..(size/2-1) loop
      j := size-1-i;
      a := ids[case when i=0 then 1 else 2+(i-1-r+size-1)%(size-1) end];
      b := ids[2+(j-1-r+size-1)%(size-1)];
      if a is null or b is null then bye := coalesce(a,b);
      else
        if rnd->'games'->g is distinct from jsonb_build_array(a,b) then raise exception 'Invalid official pairing.'; end if;
        g := g+1;
      end if;
    end loop;
    if rnd->'bye' is distinct from coalesce(to_jsonb(bye),'null'::jsonb)
       or jsonb_array_length(rnd->'games') is distinct from g then raise exception 'Invalid official round.'; end if;
  end loop;
end; $$;
revoke all on function private.validate_circle_schedule(jsonb,text[]) from public, anon, authenticated;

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
       or coalesce(tournament_record->>'lifecycle','') not in ('registration','round-robin') then
      raise exception 'Tournament state is invalid.';
    end if;

    -- Prompt 02A's persisted state had no team collection. It remains a valid
    -- legacy registration state and is upgraded by the application sanitizer.
    if tournament_record->>'schemaVersion' = '1' and tournament_record->>'lifecycle' = 'registration' then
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

    if tournament_record->>'lifecycle' = 'round-robin' then
      perform private.validate_circle_schedule(tournament_record->'schedule', seen_team_ids);
      if session_record->>'status' is distinct from 'active' or coalesce((session_record->>'courtCount')::integer,0) < 1
         or session_record->'waitingQueue' is distinct from '[]'::jsonb or session_record->'queuedGames' is distinct from '[]'::jsonb
         or exists (select from jsonb_array_elements(session_record->'matches') m where m->>'status' not in ('completed','voided')) then
        raise exception 'Invalid active tournament session.';
      end if;
    end if;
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
  for next_session in select value from jsonb_array_elements(p_next->'sessions') where value->'tournament'->>'lifecycle'='round-robin' loop
    select value into previous_session from jsonb_array_elements(p_previous->'sessions') where value->>'id'=next_session->>'id';
    previous_tournament := previous_session->'tournament';
    next_tournament := next_session->'tournament';
    if previous_tournament->>'lifecycle' = 'registration' then
      if previous_session->>'status' is distinct from 'active' or previous_session->>'id' is distinct from p_previous->>'activeSessionId'
         or (previous_session-'tournament') is distinct from (next_session-'tournament')
         or (previous_tournament-'lifecycle') is distinct from (next_tournament-array['lifecycle','schedule'])
         then raise exception 'Tournament roster changed during initialization.'; end if;
    elsif previous_tournament is distinct from next_tournament then raise exception 'Official tournament is immutable.'; end if;
  end loop;
  for previous_session in select value from jsonb_array_elements(p_previous->'sessions') loop
    previous_tournament := previous_session->'tournament';
    if jsonb_typeof(previous_tournament) is distinct from 'object'
 then
      continue;
    end if;
    select value into next_session
    from jsonb_array_elements(p_next->'sessions')
    where value->>'id' = previous_session->>'id';
    if next_session is null then
      raise exception 'A tournament registration session cannot be removed from the venue snapshot.';
    end if;
    next_tournament := next_session->'tournament';
    if previous_tournament->>'lifecycle'='round-robin' and previous_tournament is distinct from next_tournament then raise exception 'Official tournament is immutable.'; end if;
    if next_tournament->>'lifecycle'='round-robin' then continue; end if;
    if next_tournament is null then
      if previous_tournament->>'lifecycle' is distinct from 'registration'
         or coalesce(previous_tournament->>'schemaVersion','') not in ('1','2')
         or previous_session->>'status' is distinct from 'active'
         or p_previous->>'activeSessionId' is distinct from previous_session->>'id'
         or next_session->'waitingQueue' is distinct from '[]'::jsonb
         or next_session->'queuedGames' is distinct from '[]'::jsonb
         or exists (select 1 from jsonb_array_elements(previous_session->'matches') m
                    where coalesce(m->>'status','') not in ('completed','voided'))
         or (previous_session - array['tournament','waitingQueue','queuedGames','queueEnteredAt'])
            is distinct from (next_session - array['waitingQueue','queuedGames','queueEnteredAt'])
         or (p_previous - 'sessions') is distinct from (p_next - 'sessions')
         or (select jsonb_agg(v order by n) from jsonb_array_elements(p_previous->'sessions') with ordinality a(v,n) where v->>'id' <> previous_session->>'id')
            is distinct from (select jsonb_agg(v order by n) from jsonb_array_elements(p_next->'sessions') with ordinality a(v,n) where v->>'id' <> previous_session->>'id') then
        raise exception 'Unsafe tournament registration exit.';
      end if;
      continue;
    end if;
    if previous_tournament->>'schemaVersion' = '1' then continue; end if;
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


create or replace function private.guard_tournament_team_identity() returns trigger language plpgsql security definer set search_path='' as $$
begin
  perform private.assert_tournament_team_identity_stable(case when tg_op='UPDATE' then old.snapshot end,new.snapshot);
  return new;
end; $$;
drop trigger if exists venue_operational_state_tournament_team_identity on public.venue_operational_state;
create trigger venue_operational_state_tournament_team_identity before insert or update of snapshot on public.venue_operational_state
for each row execute function private.guard_tournament_team_identity();
