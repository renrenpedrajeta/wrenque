begin;
select plan(8);

select ok(
  to_regprocedure('public.cancel_device_login_challenge(uuid)') is not null,
  'a dedicated challenge-cancellation RPC exists'
);
select ok(
  not has_function_privilege('anon','public.cancel_device_login_challenge(uuid)','execute'),
  'anonymous callers cannot cancel authentication challenges'
);

insert into auth.users (
  id,aud,role,email,email_confirmed_at,encrypted_password,
  raw_app_meta_data,raw_user_meta_data,created_at,updated_at
) values
  ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','authenticated','authenticated','cancel-a@example.test',now(),'','{}'::jsonb,'{}'::jsonb,now(),now()),
  ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','authenticated','authenticated','cancel-b@example.test',now(),'','{}'::jsonb,'{}'::jsonb,now(),now());
update public.profiles set account_status='active'
where user_id in ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');

set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","session_id":"77777777-7777-4777-8777-777777777777","role":"authenticated"}',true);
select set_config('test.device_challenge_a',public.begin_device_login_challenge(repeat('a',64))::text,true);
select ok(current_setting('test.device_challenge_a',true) ~ '^[0-9a-f-]{36}$','active account can start a pending device challenge');
select is(public.cancel_device_login_challenge(current_setting('test.device_challenge_a',true)::uuid),true,'the matching signed-in account can cancel its challenge');
reset role;
select ok((select invalidated_at is not null from public.device_login_challenges where id=current_setting('test.device_challenge_a',true)::uuid),'cancellation invalidates the pending challenge row');

set local role authenticated;
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select set_config('request.jwt.claims','{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","session_id":"88888888-8888-4888-8888-888888888888","role":"authenticated"}',true);
select set_config('test.device_challenge_b',public.begin_device_login_challenge(repeat('b',64))::text,true);
select ok(current_setting('test.device_challenge_b',true) ~ '^[0-9a-f-]{36}$','second account can start its own challenge');
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","session_id":"77777777-7777-4777-8777-777777777777","role":"authenticated"}',true);
select is(public.cancel_device_login_challenge(current_setting('test.device_challenge_b',true)::uuid),false,'an account cannot cancel another account’s challenge');
reset role;
select ok((select invalidated_at is null and consumed_at is null from public.device_login_challenges where id=current_setting('test.device_challenge_b',true)::uuid),'cross-account cancellation leaves the other challenge untouched');

select * from finish();
rollback;
