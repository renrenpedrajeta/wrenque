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

