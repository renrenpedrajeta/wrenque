begin;
set local search_path=extensions,public;
select plan(4);
create temp table fixtures as
select '{"activeSessionId":"qa","players":[],"sessions":[{"id":"qa","status":"active","matches":[],"waitingQueue":[],"queuedGames":[],"tournament":{"schemaVersion":2,"lifecycle":"registration","teams":[],"nextTeamNumber":1}}]}'::jsonb as old;
alter table fixtures add column restored jsonb;
update fixtures set restored=old #- '{sessions,0,tournament}';
select lives_ok('select private.assert_tournament_team_identity_stable(old,restored) from fixtures','registration exit accepted');
select throws_ok($q$select private.assert_tournament_team_identity_stable(jsonb_set(old,'{sessions,0,tournament,lifecycle}','"playing"'),restored) from fixtures$q$,'P0001','Unsafe tournament registration exit.','unsupported stage blocked');
select throws_ok($q$select private.assert_tournament_team_identity_stable(jsonb_set(old,'{sessions,0,matches}','[{"status":"live"}]'),restored) from fixtures$q$,'P0001','Unsafe tournament registration exit.','unresolved match blocked');
select throws_ok($q$select private.assert_tournament_team_identity_stable(old,jsonb_set(restored,'{players}','[{}]')) from fixtures$q$,'P0001','Unsafe tournament registration exit.','profile changes blocked');
select * from finish();
rollback;
