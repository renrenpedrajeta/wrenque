begin;
select plan(26);

select ok(to_regclass('public.player_accounts') is not null, 'minimal global player identity table exists');
select ok(to_regclass('public.player_email_challenges') is not null, 'temporary OTP challenges are server-side');
select ok(not has_table_privilege('anon','public.player_accounts','select'), 'anon cannot read player identities');
select ok(not has_table_privilege('authenticated','public.player_accounts','select'), 'authenticated clients cannot read player identities');
select ok(has_table_privilege('service_role','public.player_accounts','select'), 'server service role can validate player identities');
select ok(not has_table_privilege('anon','public.player_email_challenges','select'), 'anon cannot read OTP challenge records');
select ok(not has_table_privilege('authenticated','public.player_email_challenges','select'), 'authenticated clients cannot read OTP challenge records');
select ok(not has_function_privilege('anon','public.begin_player_email_challenge(text)','execute'), 'anon cannot create OTP challenges directly');
select ok(not has_function_privilege('authenticated','public.begin_player_email_attempt(uuid,text)','execute'), 'players cannot alter attempt counters directly');
select ok(not has_function_privilege('anon','public.consume_player_email_challenge(uuid,text)','execute'), 'anon cannot consume challenge records');

set local role service_role;
select set_config('test.player_email_digest', repeat('a',64), true);
select set_config('test.player_challenge', (
  select challenge_id::text from public.begin_player_email_challenge(current_setting('test.player_email_digest'))
  where allowed
), true);
select is((select allowed from public.begin_player_email_attempt(current_setting('test.player_challenge')::uuid,current_setting('test.player_email_digest'))), true, 'active code challenge accepts an attempt');
select is((select attempts_remaining from public.begin_player_email_attempt(current_setting('test.player_challenge')::uuid,current_setting('test.player_email_digest'))), 3, 'each submitted code consumes one server-side attempt');
select is((select attempts_remaining from public.begin_player_email_attempt(current_setting('test.player_challenge')::uuid,current_setting('test.player_email_digest'))), 2, 'third incorrect attempt is counted');
select is((select attempts_remaining from public.begin_player_email_attempt(current_setting('test.player_challenge')::uuid,current_setting('test.player_email_digest'))), 1, 'fourth incorrect attempt is counted');
select is((select attempts_remaining from public.begin_player_email_attempt(current_setting('test.player_challenge')::uuid,current_setting('test.player_email_digest'))), 0, 'fifth incorrect attempt uses the final attempt');
select is((select allowed from public.begin_player_email_attempt(current_setting('test.player_challenge')::uuid,current_setting('test.player_email_digest'))), false, 'sixth verification attempt is rejected');
select is((select allowed from public.begin_player_email_challenge(current_setting('test.player_email_digest'))), false, 'resend cooldown is enforced');

update public.player_email_challenges set created_at = now() - interval '61 seconds'
where id = current_setting('test.player_challenge')::uuid;
select set_config('test.player_resend_challenge', (
  select challenge_id::text from public.begin_player_email_challenge(current_setting('test.player_email_digest')) where allowed
), true);
select ok(current_setting('test.player_resend_challenge',true) ~ '^[0-9a-f-]{36}$', 'resend creates a fresh challenge after cooldown');
select is((select allowed from public.begin_player_email_attempt(current_setting('test.player_challenge')::uuid,current_setting('test.player_email_digest'))), false, 'resending invalidates the prior challenge');
select is((select allowed from public.begin_player_email_attempt(current_setting('test.player_resend_challenge')::uuid,current_setting('test.player_email_digest'))), true, 'new challenge accepts attempts');
update public.player_email_challenges set expires_at = now() - interval '1 second'
where id = current_setting('test.player_resend_challenge')::uuid;
select is((select allowed from public.begin_player_email_attempt(current_setting('test.player_resend_challenge')::uuid,current_setting('test.player_email_digest'))), false, 'expired challenges reject verification attempts');

insert into public.player_email_challenges (id,email_digest,expires_at)
values ('cccccccc-cccc-4ccc-8ccc-cccccccccccc', repeat('d',64), now() + interval '10 minutes');
select is((select allowed from public.begin_player_email_attempt('cccccccc-cccc-4ccc-8ccc-cccccccccccc',repeat('d',64))), true, 'a fresh challenge accepts an attempt');
select is(public.consume_player_email_challenge('cccccccc-cccc-4ccc-8ccc-cccccccccccc',repeat('d',64)), true, 'verified challenge can be consumed once');
select is(public.consume_player_email_challenge('cccccccc-cccc-4ccc-8ccc-cccccccccccc',repeat('d',64)), false, 'consumed challenge cannot be replayed');

insert into public.player_email_challenges (email_digest,created_at,expires_at)
select repeat('b',64), now() - interval '2 minutes', now() + interval '8 minutes' from generate_series(1,5);
select is((select allowed from public.begin_player_email_challenge(repeat('b',64))), false, 'fifth request in the one-hour window is rate-limited');
select ok((select retry_after_seconds > 0 from public.begin_player_email_challenge(repeat('b',64))), 'rate limit returns a positive wait period');
reset role;
select * from finish();
rollback;
