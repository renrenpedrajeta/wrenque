-- Disposable runtime fixture only. Every write rolls back.
begin;
set local search_path=extensions,public;
select plan(10);
update public.wrenque_release_flags set enabled=true where flag_key='pikolscore_integration';
create temp table sample as select a.id,a.device_id,a.session_id,d.connection_revision from pikol_internal.assignments a join pikol_internal.devices d on a.device_id=d.id where d.credential_verifier=pikol_internal.device_verifier(repeat('A',43)) order by approved_at desc limit 1;
update pikol_internal.devices set expires_at=now()+interval '10 minutes',revoked_at=null where id in (select device_id from sample);
update pikol_internal.assignments set released_at=null,released_kind=null where id in (select id from sample);
-- A second active venue uses the same court label with its own approved device.
create temp table other_scope as select gen_random_uuid() v,gen_random_uuid() s,gen_random_uuid() d,
 gen_random_uuid() i,gen_random_uuid() r,gen_random_uuid() a,approved_by actor from pikol_internal.assignments where id in(select id from sample);
insert into public.venues(id,slug,name,created_by) select v,'other-'||v,'Closure isolation',actor from other_scope;
insert into public.venue_live_sessions(id,venue_id,name,created_by) select s,v,'Other active session',actor from other_scope;
insert into pikol_internal.devices(id,credential_verifier,issued_at,expires_at)
select d,extensions.digest(d::text,'sha256'),now(),now()+interval '1 hour' from other_scope;
insert into pikol_internal.invitations(id,venue_id,session_id,court_id,controller_generation,qr_verifier,code_verifier,expires_at,closed_at,closed_kind)
select i,v,s,'court-1',1,extensions.digest(i::text,'sha256'),extensions.digest(r::text,'sha256'),now()+interval '1 hour',now(),'redeemed' from other_scope;
insert into pikol_internal.requests(id,request_key,device_id,invitation_id,venue_id,session_id,court_id,controller_generation,display_name,payload_hash,status)
select r,'other',d,i,v,s,'court-1',1,'Other umpire',extensions.digest(r::text,'sha256'),'approved' from other_scope;
insert into pikol_internal.assignments(id,request_id,device_id,venue_id,session_id,court_id,generation,controller_generation,approved_by)
select a,r,d,v,s,'court-1',1,1,actor from other_scope;
create temp table before_audit as select to_jsonb(e) value from public.security_audit_events e;
create temp table before_operations as select venue_id,snapshot from public.venue_operational_state;
create temp table before_play as select to_jsonb(e) as value from pikol_internal.executions e;
create temp table before_results as select to_jsonb(s) as value from pikol_internal.submissions s;
select is(pikol_internal.runtime_device('status',repeat('A',43))->>'status','approved','assignment is initially approved');
update public.venue_live_sessions set session_status='ended',ended_at=now() where id in(select session_id from sample);
select is(pikol_internal.runtime_device('status',repeat('A',43))->>'status','session_closed','device sees closed session');
select is((pikol_internal.runtime_device('status',repeat('A',43))->>'revision')::bigint,(select connection_revision+1 from sample),'one revision added');
update public.venue_live_sessions set session_status='archived' where id in(select session_id from sample);
select is((pikol_internal.runtime_device('status',repeat('A',43))->>'revision')::bigint,(select connection_revision+1 from sample),'archival does not add another revision');
select ok((select count(*) from before_play)>0 and (select count(*) from before_results)>0 and
 (select jsonb_agg(value order by value) from before_play)=(select jsonb_agg(to_jsonb(e) order by to_jsonb(e)) from pikol_internal.executions e) and
 (select jsonb_agg(value order by value) from before_results)=(select jsonb_agg(to_jsonb(s) order by to_jsonb(s)) from pikol_internal.submissions s),'executions and results retained');
select is((select released_kind from pikol_internal.assignments where id in(select id from sample)),'session_closed','assignment is released');
select ok(exists(select from other_scope x join pikol_internal.assignments a on a.id=x.a join pikol_internal.devices d on d.id=x.d
 where a.released_at is null and d.connection_revision=0),'other venue assignment and revision preserved');
select throws_ok($q$select pikol_internal.authorized_assignment(repeat('A',43),a.id,a.generation) from pikol_internal.assignments a join sample x on x.id=a.id$q$,'P0001','Court authorization denied','ended court cannot authorize scoring');
select is_empty($q$select value from before_audit except all select to_jsonb(e) from public.security_audit_events e$q$,'prior audit records retained');
select is_empty($q$select venue_id,snapshot from before_operations except all select venue_id,snapshot from public.venue_operational_state$q$,'operational snapshots retained');
select * from finish();
rollback;
