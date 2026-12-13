-- Run after the disposable runtime context and takeover fixture.
begin;
set local search_path=extensions,public;
update public.user_sessions set expires_at=now()+interval '1 hour' where provider_session_id in (select owner_provider_session_id from public.venue_controller_ownership where venue_id='11111111-1111-4111-8111-111111111111');
select plan(15);
update public.wrenque_release_flags set enabled=true where flag_key='pikolscore_integration';
update public.venue_controller_ownership set lease_expires_at=now()+interval '1 hour'
where venue_id='11111111-1111-4111-8111-111111111111';
create temp table cases(label text primary key,body text,signature bytea);
create temp table scope as select jsonb_build_object('op','status','target',gen_random_uuid(),'session',l.id,'court','court-1','generation',o.generation,
 'actor',o.owner_user_id,'provider_session',o.owner_provider_session_id,'venue',l.venue_id,'aud','wrenque-pikol-organizer','exp',floor(extract(epoch from clock_timestamp()))+25) b
 from public.venue_live_sessions l join public.venue_controller_ownership o using(venue_id) where l.id='44444444-4444-4444-8444-444444444444';
insert into cases select 'valid',b::text,extensions.hmac(convert_to(b::text,'utf8'),secret,'sha256') from scope,pikol_internal.organizer_signing_key;
insert into cases select 'modified-'||name,(b||delta)::text,signature from cases,scope,(values
 ('actor',jsonb_build_object('actor',gen_random_uuid())),('provider',jsonb_build_object('provider_session',gen_random_uuid())),
 ('venue',jsonb_build_object('venue',gen_random_uuid())),('session',jsonb_build_object('session',gen_random_uuid())),
 ('court','{"court":"court-2"}'::jsonb),('generation','{"generation":77}'::jsonb),
 ('operation','{"op":"issue"}'::jsonb),('target',jsonb_build_object('target',gen_random_uuid())),
 ('argument','{"assignment_generation":88}'::jsonb)) t(name,delta) where label='valid';
insert into cases select name,payload,extensions.hmac(convert_to(payload,'utf8'),secret,'sha256') from scope,pikol_internal.organizer_signing_key,
 lateral (values ('expired',(b||'{"exp":0}')::text),('wrong-session',(b||jsonb_build_object('session',gen_random_uuid()))::text),
 ('wrong-venue',(b||jsonb_build_object('venue',gen_random_uuid()))::text),('old-controller',(b||'{"generation":1}')::text),
 ('wrong-provider',(b||jsonb_build_object('provider_session',gen_random_uuid()))::text)) t(name,payload);
grant select on cases to pikol_organizer_runtime;
-- pgTAP assertion functions may be in a schema unavailable to restricted roles.
-- Run JUST the protected operation as the organizer.
create function pg_temp.attempt(which text) returns text language plpgsql as $$
declare payload text; mac bytea;
begin
 set local role pikol_organizer_runtime;
 select body,signature into strict payload,mac from pg_temp.cases where label=which;
 perform pikol_internal.runtime_organizer(payload,mac);
 reset role;
 return 'accepted';
exception when others then return sqlerrm;
end $$;
select is(pg_temp.attempt(label),case when label='valid' then 'accepted' when label='expired' or label like 'modified-%' then 'Organizer attestation denied' else 'Court authorization denied' end,label)
from cases order by label;
select * from finish();
rollback;
