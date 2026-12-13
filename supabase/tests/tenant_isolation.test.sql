begin;
select plan(3);

-- Synthetic auth users are created only inside this rolled-back test fixture.
insert into auth.users (
  id, aud, role, email, encrypted_password,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at
) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'venue-a@example.test', '', '{}'::jsonb, '{}'::jsonb, now(), now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'authenticated', 'authenticated', 'venue-b@example.test', '', '{}'::jsonb, '{}'::jsonb, now(), now());

insert into public.user_sessions(provider_session_id,user_id,expires_at) values
  ('77777777-7777-4777-8777-777777777777','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',now()+interval '1 day'),
  ('88888888-8888-4888-8888-888888888888','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',now()+interval '1 day');

update public.profiles set account_status = 'active'
where user_id in (
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
);

insert into public.venues (id, slug, name, created_by) values
  ('11111111-1111-4111-8111-111111111111', 'venue-a', 'Venue A', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('22222222-2222-4222-8222-222222222222', 'venue-b', 'Venue B', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into public.venue_memberships (venue_id, user_id, role, membership_status) values
  ('11111111-1111-4111-8111-111111111111', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'venue_admin', 'active'),
  ('22222222-2222-4222-8222-222222222222', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', 'venue_admin', 'active');
insert into public.venue_live_sessions (id, venue_id, name, created_by) values
  ('33333333-3333-4333-8333-333333333333', '11111111-1111-4111-8111-111111111111', 'A Session', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('44444444-4444-4444-8444-444444444444', '22222222-2222-4222-8222-222222222222', 'B Session', 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');
insert into public.venue_live_operations (
  venue_id, live_session_id, idempotency_key, operation_type, payload, actor_user_id
) values
  ('11111111-1111-4111-8111-111111111111', '33333333-3333-4333-8333-333333333333', '55555555-5555-4555-8555-555555555555', 'fixture', '{}'::jsonb, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
  ('22222222-2222-4222-8222-222222222222', '44444444-4444-4444-8444-444444444444', '66666666-6666-4666-8666-666666666666', 'fixture', '{}'::jsonb, 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', true);
select set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","session_id":"77777777-7777-4777-8777-777777777777","role":"authenticated"}', true);

select is(
  (select count(*)::integer from public.venue_live_sessions),
  1,
  'Venue A admin sees their live session and cannot see Venue B'
);
select is(
  (select count(*)::integer from public.venue_live_operations),
  1,
  'Venue A admin sees their operations and cannot read Venue B operations'
);
select ok(
  not has_table_privilege('authenticated', 'public.venue_live_sessions', 'INSERT'),
  'authenticated clients have no direct write privilege'
);

select * from finish();
rollback;
