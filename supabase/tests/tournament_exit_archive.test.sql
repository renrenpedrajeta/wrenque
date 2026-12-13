begin;
set local search_path=extensions,public;
select plan(12);
create temp table snapshots(venue_id uuid,snapshot jsonb);
create temp table candidate(v jsonb);
insert into snapshots values ('10000000-0000-4000-8000-000000000001',
'{"activeSessionId":"s","sessions":[{"id":"s","status":"active","name":"QA","courtCount":2,"tournament":{"lifecycle":"round-robin","schedule":{"id":"T","rounds":[{"games":[["A","B"],["C","D"]]}]},"play":{"records":{"T/1/1":{"status":"live","court":2}}}}}]}');
create trigger guard after update of snapshot on snapshots for each row execute function private.guard_tournament_team_identity();
set local request.jwt.claim.sub='10000000-0000-4000-8000-000000000002';
set local wrenque.recovery_generation='5';
set local wrenque.recovery_operation='round_robin_end';
insert into candidate select snapshot from snapshots;
update candidate set v=jsonb_set(v,'{sessions,0}',(v#>'{sessions,0}')-'tournament'||jsonb_build_object('tournamentArchives',jsonb_build_array(
 jsonb_build_object('name','QA','courtCount',2,'tournament',v#>'{sessions,0,tournament}','canceledMatchIds',jsonb_build_array('T/1/1','T/1/2'),
 'termination',jsonb_build_object('actor',auth.uid(),'venue','10000000-0000-4000-8000-000000000001','generation',5,'at',floor(extract(epoch from now())*1000),
 'tournamentId','T','from','round-robin','lifecycle','force-ended','live',1,'remaining',1,'completed',0)))));
select throws_ok($q$update snapshots set snapshot=jsonb_set(v,'{sessions,0,tournamentArchives,0,termination,generation}','4') from candidate$q$,'P0001','Invalid tournament termination or archive.','stale controller metadata');
select throws_ok($q$update snapshots set snapshot=jsonb_set(v,'{sessions,0,tournamentArchives,0,termination,venue}','"other"') from candidate$q$,'P0001','Invalid tournament termination or archive.','cross-venue metadata');
select throws_ok($q$update snapshots set snapshot=jsonb_set(v,'{sessions,0,tournamentArchives,0,termination,actor}','"other"') from candidate$q$,'P0001','Invalid tournament termination or archive.','wrong organizer');
select throws_ok($q$update snapshots set snapshot=jsonb_set(v,'{sessions,0,tournamentArchives,0,canceledMatchIds}','[]') from candidate$q$,'P0001','Invalid tournament termination or archive.','omitted canceled matches');
select throws_ok($q$update snapshots set snapshot=jsonb_set(v,'{sessions,0,status}','"ended"') from candidate$q$,'P0001','Invalid tournament termination or archive.','venue session must remain active');
select ok((select snapshot#>'{sessions,0,tournament}' is not null and snapshot#>'{sessions,0,tournamentArchives}' is null from snapshots),'rejections leave original and no orphan archive');
select lives_ok('update snapshots set snapshot=v from candidate','exact transition accepted');
select throws_ok('update snapshots set snapshot=v from candidate','P0001','No official tournament to end.','duplicate rejected');
set local wrenque.recovery_operation='round_robin_finish';
select throws_ok($q$update snapshots set snapshot=snapshot#-'{sessions,0,tournamentArchives}'$q$,'P0001','Tournament archives are immutable.','cannot erase archive');
select throws_ok($q$update snapshots set snapshot=jsonb_set(snapshot,'{sessions,0,tournament}',snapshot#>'{sessions,0,tournamentArchives,0,tournament}')$q$,'P0001','Invalid tournament archive or reused schedule.','cannot restart old schedule');
select ok(not has_function_privilege('anon','public.end_venue_tournament(uuid,bigint,uuid,text,jsonb,bigint)','execute'),'anonymous RPC denied');
select throws_ok($q$select public.end_venue_tournament(gen_random_uuid(),0,gen_random_uuid(),'round_robin_end','{}',5)$q$,'P0001','Verified account session required.','unverified organizer rejected by fenced save');
select * from finish();
rollback;
