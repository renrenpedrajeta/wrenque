begin;
set local search_path=extensions,public;
select plan(14);
insert into auth.users(id,aud,role,email,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values ('aa000000-0000-4000-8000-000000000001','authenticated','authenticated','pikol-foundation@example.test','{}','{}',now(),now());
insert into public.venues(id,slug,name,created_by)
values ('aa000000-0000-4000-8000-000000000002','pikol-foundation','Pikol Foundation QA','aa000000-0000-4000-8000-000000000001');
insert into public.venue_live_sessions(id,venue_id,name,session_status,state_schema_version,created_by,started_at)
values ('aa000000-0000-4000-8000-000000000003','aa000000-0000-4000-8000-000000000002','Pikol Foundation QA','active',1,'aa000000-0000-4000-8000-000000000001',now());
create temp table ctx as select venue_id,id as session_id,created_by as actor from public.venue_live_sessions
where id='aa000000-0000-4000-8000-000000000003';
insert into pikol_internal.devices(id,credential_verifier,issued_at,expires_at)
select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,digest(n::text,'sha256'),now(),now()+interval '1 hour' from generate_series(1,3) n;
insert into pikol_internal.invitations(id,venue_id,session_id,court_id,controller_generation,qr_verifier,code_verifier,expires_at)
select ('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,venue_id,session_id,'court-'||n,1,digest('qr'||n,'sha256'),digest('code'||n,'sha256'),now()+interval '5 minutes' from ctx,generate_series(1,3) n;
insert into pikol_internal.requests(id,request_key,device_id,invitation_id,venue_id,session_id,court_id,controller_generation,display_name,payload_hash)
select i.id,i.id::text,('00000000-0000-4000-8000-'||lpad((case when n=3 then 1 else n end)::text,12,'0'))::uuid,i.id,i.venue_id,i.session_id,i.court_id,1,'QA',digest('request'||n,'sha256')
from generate_series(1,3) n join pikol_internal.invitations i on i.id=('10000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid;
insert into pikol_internal.assignments(request_id,device_id,venue_id,session_id,court_id,generation,controller_generation,approved_by)
select r.id,r.device_id,r.venue_id,r.session_id,r.court_id,1,1,c.actor from pikol_internal.requests r cross join ctx c where r.court_id='court-1';
select throws_ok($q$insert into pikol_internal.assignments(request_id,device_id,venue_id,session_id,court_id,generation,controller_generation,approved_by)
select r.id,r.device_id,r.venue_id,r.session_id,r.court_id,1,1,c.actor from pikol_internal.requests r cross join ctx c where r.court_id='court-3'$q$,'23505',null,'one active assignment per device');
select throws_ok($q$update pikol_internal.assignments set session_id=gen_random_uuid()$q$,'23503',null,'assignment cannot change session independently');
select throws_ok($q$update pikol_internal.invitations set code_verifier=digest('code1','sha256') where court_id='court-2'$q$,'23505',null,'active codes are globally unique');
update pikol_internal.invitations set created_at=now()-interval '2 hours',expires_at=now()-interval '1 hour' where court_id='court-1';
select pikol_internal.close_expired_invitations();
select lives_ok($q$update pikol_internal.invitations set code_verifier=digest('code1','sha256') where court_id='court-2'$q$,'code reusable after expiry transition');
insert into pikol_internal.executions(id,venue_id,session_id,court_id,official_match_id,origin,teams,rules)
select '20000000-0000-4000-8000-000000000001',venue_id,session_id,'court-1','schedule/1/1','tournament','[{},{}]','{}' from ctx;
select throws_ok($q$insert into pikol_internal.executions(venue_id,session_id,court_id,official_match_id,origin,teams,rules)
select venue_id,session_id,'court-1','other','open','[{},{}]','{}' from ctx$q$,'23505',null,'one unresolved execution per court');
update pikol_internal.executions set status='canceled',ended_at=now();
insert into pikol_internal.executions(venue_id,session_id,court_id,official_match_id,origin,teams,rules,previous_execution_id)
select venue_id,session_id,court_id,official_match_id,origin,teams,rules,id from pikol_internal.executions;
select is((select count(distinct id) from pikol_internal.executions where official_match_id='schedule/1/1'),2::bigint,'restart preserves official ID and creates distinct UUID');
insert into pikol_internal.receipts(action_key,device_id,venue_id,session_id,court_id,payload_hash,outcome)
select 'test',device_id,venue_id,session_id,court_id,digest('a','sha256'),'accepted' from pikol_internal.assignments;
select throws_ok($q$insert into pikol_internal.receipts(action_key,device_id,venue_id,session_id,court_id,payload_hash,outcome)
select action_key,device_id,venue_id,session_id,court_id,payload_hash,outcome from pikol_internal.receipts$q$,'23505',null,'duplicate receipt rejected');
create temp table baseline as select venue_id,snapshot from public.venue_operational_state;
update pikol_internal.executions set revision=1,engine='{"scores":[8,6]}' where ended_at is null;
select is((select count(*) from baseline b join public.venue_operational_state s using(venue_id) where b.snapshot is distinct from s.snapshot),0::bigint,'scoring writes preserve snapshot');
update public.venue_operational_state set snapshot=jsonb_set(snapshot,'{auditTest}', 'true');
select is((select engine from pikol_internal.executions where ended_at is null),'{"scores":[8,6]}'::jsonb,'snapshot update preserves engine');
select is((select count(*) from pg_class where relnamespace='pikol_internal'::regnamespace and relkind='r' and relrowsecurity and relname in ('devices','invitations','requests','assignments','executions','receipts','submissions','official_decisions')),8::bigint,'all integration tables enable RLS');
select ok(not has_schema_privilege('anon','pikol_internal','usage'),'anonymous cannot use schema');
select ok(not has_schema_privilege('authenticated','pikol_internal','usage'),'player and venue admin both denied direct schema access');
select ok(not has_schema_privilege('service_role','pikol_internal','usage'),'generic service role denied');
select is((select enabled from public.wrenque_release_flags where flag_key='pikolscore_integration'),false,'integration gate OFF');
select * from finish();
rollback;

