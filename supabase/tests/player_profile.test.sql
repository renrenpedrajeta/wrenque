begin;
select plan(35);

select ok(to_regclass('public.player_profiles') is not null, 'global player profile table exists');
select ok(to_regclass('public.player_profile_photos') is not null, 'four-slot photo table exists');
select ok((select relrowsecurity from pg_class where oid='public.player_profiles'::regclass), 'profile RLS is enabled');
select ok((select relforcerowsecurity from pg_class where oid='public.player_profiles'::regclass), 'profile RLS is forced');
select ok((select relrowsecurity from pg_class where oid='public.player_profile_photos'::regclass), 'photo metadata RLS is enabled');
select ok(not has_table_privilege('anon','public.player_profiles','select'), 'anon cannot read global profiles');
select ok(not has_table_privilege('authenticated','public.player_profiles','select'), 'players cannot query profile metadata outside the server boundary');
select ok(not has_table_privilege('authenticated','public.player_profile_photos','select'), 'players cannot query photo object keys directly');
select ok(has_table_privilege('service_role','public.player_profiles','select'), 'server can read profile records');
select is((select public from storage.buckets where id='player-avatars'), false, 'avatar bucket is private');
select is((select file_size_limit::integer from storage.buckets where id='player-avatars'), 2097152, 'processed avatar storage limit is two MiB');
select ok((select allowed_mime_types=array['image/webp'] from storage.buckets where id='player-avatars'), 'bucket accepts only processed WebP images');
select ok(exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='Players read own avatar files' and cmd='SELECT'), 'storage has an owner-scoped read policy');
select ok(exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='Players upload own avatar files' and cmd='INSERT'), 'storage has an owner-scoped insert policy');
select ok(exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='Players update own avatar files' and cmd='UPDATE'), 'storage has an owner-scoped update policy');
select ok(exists(select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='Players delete own avatar files' and cmd='DELETE'), 'storage has an owner-scoped delete policy');
select ok(not has_function_privilege('anon','public.save_player_profile(uuid,text,text,text,boolean)','execute'), 'anon cannot save profiles directly');
select ok(not has_function_privilege('authenticated','public.replace_player_profile_photo(uuid,smallint,text,integer,integer,integer)','execute'), 'authenticated clients cannot replace profile photos through the service RPC');

insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at)
values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','authenticated','authenticated','profile-a@example.test','',now(),'{}','{}',now(),now()),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','authenticated','authenticated','profile-b@example.test','',now(),'{}','{}',now(),now());
insert into public.player_accounts (user_id,account_status) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','active'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','active');
insert into storage.objects (bucket_id,name,metadata)
select 'player-avatars', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/' || s::text || '/v1.webp', '{"mimetype":"image/webp","size":5000}'::jsonb
from generate_series(1,4) s;
insert into storage.objects (bucket_id,name,metadata)
values ('player-avatars','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/1/other.webp','{"mimetype":"image/webp","size":5000}'::jsonb);

set local role service_role;
select is(public.replace_player_profile_photo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1::smallint,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/1/v1.webp',5000,120,180),null::text,'first photo slot has no previous object');
select is(public.replace_player_profile_photo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',2::smallint,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/2/v1.webp',5000,120,180),null::text,'second photo slot has no previous object');
select is(public.replace_player_profile_photo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',3::smallint,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/3/v1.webp',5000,120,180),null::text,'third photo slot has no previous object');
select is(public.replace_player_profile_photo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',4::smallint,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/4/v1.webp',5000,120,180),null::text,'fourth photo slot has no previous object');
select is((select profile_completed from public.save_player_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','  Ana M.  ','lower-intermediate',null,false)),false,'four photos and details remain incomplete without photo-display consent');
select is((select photo_count from public.save_player_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','  Ana M.  ','lower-intermediate',null,false)),4,'profile save retains all four photo slots');
select is((select profile_completed from public.save_player_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','  Ana M.  ','lower-intermediate','player-photo-display-v1',true)),true,'affirmative current disclosure completes the profile');
select is((select display_name from public.player_profiles where user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),'Ana M.','server trims leading and trailing name whitespace');
select is((select skill_level from public.player_profiles where user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),'lower-intermediate','global skill uses existing Wrenque tier identifier');
select ok((select profile_completed_at is not null from public.player_profiles where user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),'completion timestamp is recorded');
select throws_ok($$select * from public.save_player_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',' ','beginner',null,false)$$,'22023','Display name must contain 1 to 80 characters.','empty display names are rejected by the database');
select throws_ok($$select * from public.save_player_profile('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Ana','intermediate',null,false)$$,'22023','A valid Wrenque skill tier is required.','nonexistent skill tiers are rejected by the database');
insert into storage.objects (bucket_id,name,metadata)
values ('player-avatars','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/1/v2.webp','{"mimetype":"image/webp","size":6000}'::jsonb);
select is(public.replace_player_profile_photo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',1::smallint,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/1/v2.webp',6000,120,180),'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/1/v1.webp','replacement returns only the superseded slot object for post-commit cleanup');
select is((select object_key from public.player_profile_photos where user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and slot=1),'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/1/v2.webp','replacement atomically points the slot at the new immutable object');
select throws_ok($$select public.replace_player_profile_photo('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',5::smallint,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/5/bad.webp',5000,120,180)$$,'22023','Invalid player photo metadata.','slots outside one through four are rejected');
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}',true);
select is((select count(*)::integer from storage.objects where bucket_id='player-avatars' and name like 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/%'),5,'a player can read only objects under their own identity prefix');
select is((select count(*)::integer from storage.objects where bucket_id='player-avatars' and name like 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb/%'),0,'a player cannot read another account photo objects');
reset role;
select * from finish();
rollback;
