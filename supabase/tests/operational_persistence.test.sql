begin;
select plan(10);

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
update public.wrenque_release_flags set enabled=true
where flag_key in ('controller_enforcement','server_persistence');
insert into public.venue_live_sessions(id,venue_id,name,session_status,created_by,started_at,ended_at)
values (
  '44444444-4444-4444-8444-444444444444','11111111-1111-4111-8111-111111111111',
  'Previously ended','ended','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now(),now()
);

set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","session_id":"22222222-2222-4222-8222-222222222222","role":"authenticated","email":"persistence-test@example.test"}',true);

select ok((
  select batch_id is not null
  from public.capture_local_wrenque_backup(
    '11111111-1111-4111-8111-111111111111',
    '{"players":[],"sessions":[],"activeSessionId":null}'::jsonb
  )
), 'valid local backup capture succeeds');
select is(
  (select batch_id from public.capture_local_wrenque_backup('11111111-1111-4111-8111-111111111111','{"players":[],"sessions":[],"activeSessionId":null}'::jsonb)),
  (select batch_id from public.capture_local_wrenque_backup('11111111-1111-4111-8111-111111111111','{"players":[],"sessions":[],"activeSessionId":null}'::jsonb)),
  'duplicate backup capture returns the same batch id'
);
select is(
  (select length(source_sha256)::integer from public.capture_local_wrenque_backup('11111111-1111-4111-8111-111111111111','{"players":[],"sessions":[],"activeSessionId":null}'::jsonb)),
  64,
  'captured backup returns its SHA-256 identity'
);
select is(
  (select count(*)::integer from public.local_migration_batches where user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  1,
  'identical captures persist only one backup row'
);
select throws_ok(
  $$select * from public.capture_local_wrenque_backup('11111111-1111-4111-8111-111111111111','{"players":[],"sessions":[]}'::jsonb)$$,
  'P0001','Snapshot format is invalid.','invalid backup data is rejected'
);

select lives_ok(
  $$select public.save_venue_operational_state(
    '11111111-1111-4111-8111-111111111111',0,'33333333-3333-4333-8333-333333333333',
    'metadata-sync-test',
    '{"players":[],"sessions":[{"id":"55555555-5555-4555-8555-555555555555","name":"Completed","status":"ended","playerIds":[],"waitingQueue":[]}],"activeSessionId":null}'::jsonb,
    1
  )$$,
  'valid save and metadata synchronization succeed'
);
select is(
  (select session_status from public.venue_live_sessions where id='55555555-5555-4555-8555-555555555555'),
  'ended',
  'metadata synchronization stores the ended session status'
);
select throws_ok(
  $$select public.save_venue_operational_state(
    '11111111-1111-4111-8111-111111111111',1,'66666666-6666-4666-8666-666666666666',
    'metadata-rollback-test',
    '{"players":[],"sessions":[{"id":"77777777-7777-4777-8777-777777777777","name":"Must Roll Back","status":"ended","playerIds":[],"waitingQueue":[]},{"id":"44444444-4444-4444-8444-444444444444","name":"Previously ended","status":"active","playerIds":[],"waitingQueue":[]}],"activeSessionId":"44444444-4444-4444-8444-444444444444"}'::jsonb,
    1
  )$$,
  'P0001','An ended session cannot be restored as active.','invalid session restoration aborts the save'
);
select is(
  (select count(*)::integer from public.venue_live_sessions where id='77777777-7777-4777-8777-777777777777'),
  0,
  'metadata written earlier in a failed operation is rolled back'
);
select is(
  (select state_version::integer from public.venue_operational_state where venue_id='11111111-1111-4111-8111-111111111111'),
  1,
  'failed operation leaves the authoritative version unchanged'
);

select * from finish();
rollback;
