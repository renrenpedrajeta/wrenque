begin;
select plan(8);

insert into auth.users (
  id,aud,role,email,encrypted_password,raw_app_meta_data,raw_user_meta_data,created_at,updated_at
) values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','authenticated','authenticated','unverified-device@example.test','','{}'::jsonb,'{}'::jsonb,now(),now());
update public.profiles set account_status='active' where user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
insert into public.venues(id,slug,name,created_by)
values ('11111111-1111-4111-8111-111111111111','snapshot-test-venue','Snapshot Test','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.venue_memberships(venue_id,user_id,role,membership_status)
values ('11111111-1111-4111-8111-111111111111','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','venue_admin','active');
insert into public.venue_operational_state(venue_id,state_schema_version,state_version,snapshot,snapshot_sha256,updated_by)
values ('11111111-1111-4111-8111-111111111111',1,1,'{"players":[],"sessions":[],"activeSessionId":null}'::jsonb,repeat('a',64),'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');

select ok(to_regclass('public.venue_operational_state') is not null, 'venue-level operational snapshot table exists');
select is((select enabled from public.wrenque_release_flags where flag_key='server_persistence'), false, 'regular server persistence is disabled by default');
select ok(not has_table_privilege('authenticated','public.venue_operational_state','INSERT'), 'authenticated clients cannot directly insert snapshots');
select ok(not has_table_privilege('authenticated','public.venue_operational_state','UPDATE'), 'authenticated clients cannot directly overwrite snapshots');
select ok(exists(select 1 from pg_indexes where schemaname='public' and indexname='venue_one_active_live_session_uidx'), 'the unique active-session constraint exists');
select ok(to_regprocedure('public.save_venue_operational_state(uuid,bigint,uuid,text,jsonb,bigint)') is not null, 'CAS save RPC requires controller generation');
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","session_id":"22222222-2222-4222-8222-222222222222","role":"authenticated"}',true);
select is((select count(*)::integer from public.venue_operational_state),0,'an authenticated but unverified device cannot read venue snapshots');
select throws_ok(
  $$select public.acquire_venue_controller('11111111-1111-4111-8111-111111111111',false)$$,
  'P0001','Verified Venue Admin session required.','an unverified provider session cannot acquire venue control'
);

select * from finish();
rollback;
