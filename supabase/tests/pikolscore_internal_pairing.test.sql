begin;
set local search_path=extensions,public;
select plan(30);
insert into auth.users (
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at
) values (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','authenticated','authenticated',
  'persistence-test@example.test','','{}'::jsonb,'{}'::jsonb,now(),now()
);
update public.profiles set account_status='active'
where user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
insert into public.venues(id,slug,name,created_by)
values ('11111111-1111-4111-8111-111111111111','persistence-test-venue','Persistence Test','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.venue_memberships(venue_id,user_id,role,membership_status)
values ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','venue_admin','active');
insert into public.user_sessions(provider_session_id,user_id,expires_at)
values ('22222222-2222-4222-8222-222222222222','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now()+interval '1 day');
insert into public.venue_controller_ownership(
  venue_id,owner_user_id,owner_role,generation,owner_provider_session_id,claimed_at,lease_expires_at
) values (
  '11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','venue_admin',1,
  '22222222-2222-4222-8222-222222222222',now(),now()+interval '1 day'
);

set local request.jwt.claim.sub='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
set local request.jwt.claims='{"session_id":"22222222-2222-4222-8222-222222222222"}';
set local pikol.selected_venue='11111111-1111-4111-8111-111111111111';
select set_config('pikol.invite_key',repeat('ab',32),true);
insert into public.venue_live_sessions(id,venue_id,name,session_status,created_by,started_at)
values('44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111','QA','active','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now());
insert into public.venue_operational_state(venue_id,state_schema_version,state_version,snapshot,snapshot_sha256,updated_by)
values('11111111-1111-4111-8111-111111111111',1,1,'{"players":[],"activeSessionId":"44444444-4444-4444-8444-444444444444","sessions":[{"id":"44444444-4444-4444-8444-444444444444","courtCount":2}]}',repeat('a',64),'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
create temp view issue_one as select * from pikol_internal.issue('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444444','court-1',1);
select throws_ok('select * from issue_one','P0001','Integration disabled','default disabled');
select ok(not has_function_privilege('authenticated','pikol_internal.preview(text,text)','execute') and not has_schema_privilege('service_role','pikol_internal','usage') and not has_schema_privilege('anon','pikol_internal','usage'),'API roles denied');
update public.wrenque_release_flags set enabled=true where flag_key='pikolscore_integration';
select set_config('pikol.selected_venue','other',true);
select throws_ok('select * from issue_one','P0001','Court authorization denied','wrong selected venue');
set local pikol.selected_venue='11111111-1111-4111-8111-111111111111';
create temp table old_invite as select * from issue_one;
create temp table invite as select * from issue_one;
select throws_ok('select p.* from old_invite i cross join lateral pikol_internal.preview(i.token,null) p','P0001','Invalid invitation','replacement invalidates previous QR');
select is((select p.expires_at from invite i cross join lateral pikol_internal.preview(null,lower(i.code)) p),(select expires_at from invite),'manual preview uses fixed expiry');
select is((select count(*) from pikol_internal.invitations where closed_at is null),1::bigint,'preview does not consume');
select throws_ok($q$select pikol_internal.redeem('bad',token,null,'r','QA') from invite$q$,'P0001','Invalid credential','malformed token rejected');
create temp table req as select pikol_internal.redeem(repeat('A',43),null,code,'r','QA') as id from invite;
select is((select pikol_internal.redeem(repeat('A',43),null,code,'r','QA') from invite),(select id from req),'identical redemption recognized');
select throws_ok($q$select pikol_internal.redeem(repeat('A',43),null,code,'r','changed') from invite$q$,'P0001','Request key reused','changed payload denied');
select throws_ok($q$select pikol_internal.redeem(repeat('B',42)||'A',token,null,'other','QA') from invite$q$,'P0001','Invalid invitation','other device QR replay blocked');
select is((select connection_revision from pikol_internal.devices),1::bigint,'retries do not advance stream');
create temp table assigned as select pikol_internal.decide(id,true) as id from req;
select is((select pikol_internal.authorized_assignment(repeat('A',43),id,2) from assigned),(select id from assigned),'approved device authorized');
update public.venue_controller_ownership set lease_expires_at=now()-interval '1 second';
select is((select pikol_internal.authorized_assignment(repeat('A',43),id,2) from assigned),(select id from assigned),'lease expiration does not revoke umpire');
select throws_ok('select * from issue_one','P0001','Court authorization denied','expired organizer denied');
select pikol_internal.release_target(repeat('A',43),id,2,'release') from assigned;
select lives_ok($q$select pikol_internal.release_target(repeat('A',43),id,2,'release') from assigned$q$,'terminal release retry');
select is((select connection_revision from pikol_internal.devices),3::bigint,'release increments revision once');
select throws_ok($q$select pikol_internal.release_target(repeat('A',43),id,null,'cancel') from req$q$,'P0001','Stale release target','pending cancel cannot cancel approved request');
update public.venue_controller_ownership set lease_expires_at=now()+interval '1 hour';
create temp table device_before as select expires_at from pikol_internal.devices;
create temp table next_invite as select * from issue_one;
create temp table next_req as select pikol_internal.redeem(repeat('A',43),token,null,'next','QA') as id from next_invite;
select is((select expires_at from pikol_internal.devices),(select expires_at from device_before),'re-pair preserves credential deadline');
create temp table next_assignment as select pikol_internal.decide(id,true) id from next_req;
select throws_ok($q$select pikol_internal.release_target(repeat('A',43),id,2,'late') from assigned$q$,'P0001','Stale release target','late release cannot revoke replacement');
update pikol_internal.devices set revoked_at=now();
select throws_ok($q$select pikol_internal.authorized_assignment(repeat('A',43),id,5) from next_assignment$q$,'P0001','Device denied','revoked credential denied');
update pikol_internal.devices set revoked_at=null,issued_at=now()-interval '2 hours',expires_at=now()-interval '1 hour';
select throws_ok($q$select pikol_internal.authorized_assignment(repeat('A',43),id,5) from next_assignment$q$,'P0001','Device denied','expired credential denied');
select is((select count(*) from pikol_internal.receipts),1::bigint,'failed releases do not create receipts');
insert into pikol_internal.executions(venue_id,session_id,court_id,official_match_id,origin,status,teams,rules,engine,undo_history,clock)
values('11111111-1111-4111-8111-111111111111','44444444-4444-4444-8444-444444444444','court-1','official/1/1','tournament','result_pending','[{},{}]','{}','{"scores":[11,7]}','[{"score":10}]','{"status":"paused"}');
insert into pikol_internal.submissions(execution_id,scoring_revision,score_a,score_b,winner)
select id,revision,11,7,0 from pikol_internal.executions;
create temp table play_before as select * from pikol_internal.executions;
create temp table results_before as select * from pikol_internal.submissions;
create temp table replacement_invite as select * from issue_one;
create temp table replacement_request as select pikol_internal.redeem(repeat('B',42)||'A',token,null,'replacement','QA two') id from replacement_invite;
create temp table prior_revision as select id,connection_revision from pikol_internal.devices where expires_at<now();
create temp table replacement_assignment as select pikol_internal.decide(id,true) id from replacement_request;
select is((select released_kind from pikol_internal.assignments where id=(select id from next_assignment)),'expired','replacement approval closes expired assignment');
select is((select d.connection_revision-b.connection_revision from pikol_internal.devices d join prior_revision b using(id)),1::bigint,'expiry advances stream once');
select is((select pikol_internal.reconcile_expired_device(id) from prior_revision),false,'repeat expiry is inert');
select is((select count(*) from pikol_internal.assignments where released_at is null),1::bigint,'only replacement controls court');
create temp table outstanding as select * from issue_one;
update public.venue_controller_ownership set generation=2;
select is((select released_kind from pikol_internal.assignments where id=(select id from replacement_assignment)),'revoked','transfer revokes active assignment');
select is((select closed_kind from pikol_internal.invitations where id=(select invitation_id from outstanding)),'revoked','transfer invalidates outstanding invite');
select is((select to_jsonb(e) from pikol_internal.executions e),(select to_jsonb(b) from play_before b),'expiry and transfer preserve scoring, clock, undo and occupancy');
select is((select to_jsonb(e) from pikol_internal.submissions e),(select to_jsonb(b) from results_before b),'expiry and transfer preserve submitted result');
select * from finish();
rollback;



