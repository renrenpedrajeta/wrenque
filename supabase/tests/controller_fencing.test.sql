begin;
select plan(8);

select ok(exists(select 1 from information_schema.columns where table_schema='public' and table_name='venue_controller_ownership' and column_name='owner_provider_session_id'), 'controller ownership is bound to an authenticated provider session');
select is((select enabled from public.wrenque_release_flags where flag_key='controller_enforcement'),false,'controller enforcement is disabled by default');
select is((select enabled from public.wrenque_release_flags where flag_key='server_persistence'),false,'server persistence remains disabled by default');
select ok(to_regprocedure('public.acquire_venue_controller(uuid,boolean)') is not null, 'explicit atomic acquire/takeover RPC exists');
select ok(to_regprocedure('public.renew_venue_controller(uuid,bigint)') is not null, 'fenced lease renewal RPC exists');
select ok(to_regprocedure('public.release_venue_controller(uuid,bigint)') is not null, 'controller release RPC exists');
select ok(position('owner_provider_session_id=auth_session' in pg_get_functiondef('public.save_venue_operational_state(uuid,bigint,uuid,text,jsonb,bigint)'::regprocedure))>0, 'operational writes check provider session and generation');
select ok(position('assert_no_ending_with_unresolved_games' in pg_get_functiondef('public.save_venue_operational_state(uuid,bigint,uuid,text,jsonb,bigint)'::regprocedure))>0, 'server writes reject ending sessions with live/queued games');

select * from finish();
rollback;
