begin;
select plan(24);

create temporary table wq_invitation_test_ids (key text primary key, value text not null);
grant select, insert, update on wq_invitation_test_ids to authenticated;

-- All identities and records live only inside this rollback-only test fixture.
insert into auth.users (id,aud,role,email,encrypted_password,email_confirmed_at,raw_app_meta_data,raw_user_meta_data,created_at,updated_at) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','authenticated','authenticated','root@example.test','',now(),'{}','{}',now(),now()),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','authenticated','authenticated','new@example.test','',now(),'{}','{}',now(),now()),
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','authenticated','authenticated','existing@example.test','',now(),'{}','{}',now(),now()),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','authenticated','authenticated','wrong@example.test','',now(),'{}','{}',now(),now()),
 ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','authenticated','authenticated','replacement@example.test','',now(),'{}','{}',now(),now());
update public.profiles set account_status='active',is_super_admin=true where user_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","email":"root@example.test"}',true);
insert into wq_invitation_test_ids values ('venue_a', public.admin_create_venue('invite-a','Invitation Venue A')::text);
insert into wq_invitation_test_ids values ('venue_b', public.admin_create_venue('invite-b','Invitation Venue B')::text);
insert into wq_invitation_test_ids values ('venue_c', public.admin_create_venue('invite-c','Invitation Venue C')::text);
insert into wq_invitation_test_ids values ('venue_d', public.admin_create_venue('invite-d','Invitation Venue D')::text);
insert into wq_invitation_test_ids values ('venue_e', public.admin_create_venue('invite-e','Invitation Venue E')::text);
insert into wq_invitation_test_ids
select 'new_invite', public.admin_issue_venue_invitation(value::uuid,'new@example.test',repeat('a',64),null)::text
from wq_invitation_test_ids where key='venue_a';
select is((select account_status from public.profiles where user_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 'pending', 'new Auth identity stays pending before invite acceptance');

select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select set_config('request.jwt.claims','{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated","email":"new@example.test"}',true);
select is(public.accept_venue_invitation(repeat('a',64)), (select value::uuid from wq_invitation_test_ids where key='venue_a'), 'valid invitation accepts into its bound venue');
select is((select account_status from public.profiles where user_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 'active', 'valid invitation activates the pending account');
select is((select count(*)::integer from public.venue_memberships where user_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'), 1, 'acceptance creates one venue membership');
select throws_ok($$select public.accept_venue_invitation(repeat('a',64))$$, 'P0001', 'invitation invalid or expired', 'replay of accepted invitation is rejected');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","email":"root@example.test"}',true);
insert into wq_invitation_test_ids
select 'existing_invite_a', public.admin_issue_venue_invitation(value::uuid,'existing@example.test',repeat('b',64),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb')::text
from wq_invitation_test_ids where key='venue_a';
insert into wq_invitation_test_ids
select 'existing_invite_b', public.admin_issue_venue_invitation(value::uuid,'existing@example.test',repeat('c',64),null)::text
from wq_invitation_test_ids where key='venue_b';
select is((select extract(epoch from (i.expires_at-i.created_at))::integer from public.venue_invitations i join wq_invitation_test_ids x on x.value=i.id::text where x.key='existing_invite_b'), 172800, 'invitation expiration is exactly 48 hours after creation');
select throws_ok($$select public.accept_venue_invitation(repeat('b',64))$$, 'P0001', 'invitation email mismatch', 'invitation cannot be accepted by a different account email');

select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
select set_config('request.jwt.claims','{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","role":"authenticated","email":"existing@example.test"}',true);
select lives_ok($$select public.accept_venue_invitation(repeat('b',64))$$, 'existing account accepts a first venue invitation');
select lives_ok($$select public.accept_venue_invitation(repeat('c',64))$$, 'same existing account accepts another venue invitation');
select is((select count(*)::integer from public.profiles where lower(email)='existing@example.test'), 1, 'multiple venue invitations do not create duplicate identities');
select is((select count(*)::integer from public.venue_memberships where user_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' and membership_status='active'), 2, 'one account can hold memberships in multiple venues');
select throws_ok($$select public.admin_create_venue('forbidden','Forbidden Venue')$$, 'P0001', 'forbidden', 'Venue Admin cannot perform platform administration');
select throws_ok($$select public.admin_set_venue_status((select value::uuid from wq_invitation_test_ids where key='venue_d'),'suspended')$$, 'P0001', 'forbidden', 'Venue Admin cannot modify another venue or platform settings');

reset role;
insert into public.venue_memberships(venue_id,user_id,role,membership_status)
select value::uuid,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','staff','suspended'
from wq_invitation_test_ids where key='venue_b';
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","email":"root@example.test"}',true);
select throws_ok($$select public.admin_set_account_status('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','active')$$, 'P0001', 'only a previously suspended account can be reactivated; pending accounts require invitation acceptance', 'Super Admin cannot activate a pending account outside invitation acceptance');
select throws_ok($$select public.admin_set_membership_status((select id from public.venue_memberships where user_id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' and role='staff'),'active')$$, 'P0001', 'Staff access is reserved and inactive in V1', 'Staff membership cannot be activated in V1');
insert into wq_invitation_test_ids
select 'resend_old', public.admin_issue_venue_invitation(value::uuid,'wrong@example.test',repeat('e',64),null)::text
from wq_invitation_test_ids where key='venue_c';
insert into wq_invitation_test_ids
select 'resend_new', public.admin_issue_venue_invitation(value::uuid,'wrong@example.test',repeat('f',64),null)::text
from wq_invitation_test_ids where key='venue_c';
select set_config('request.jwt.claim.sub','dddddddd-dddd-4ddd-8ddd-dddddddddddd',true);
select set_config('request.jwt.claims','{"sub":"dddddddd-dddd-4ddd-8ddd-dddddddddddd","role":"authenticated","email":"wrong@example.test"}',true);
select throws_ok($$select public.accept_venue_invitation(repeat('e',64))$$, 'P0001', 'invitation invalid or expired', 'resending invalidates the previous bearer token');
select lives_ok($$select public.accept_venue_invitation(repeat('f',64))$$, 'replacement resend link remains usable');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","email":"root@example.test"}',true);
insert into wq_invitation_test_ids
select 'revoked', public.admin_issue_venue_invitation(value::uuid,'existing@example.test',repeat('1',64),'dddddddd-dddd-4ddd-8ddd-dddddddddddd')::text
from wq_invitation_test_ids where key='venue_c';
select lives_ok($$select public.admin_revoke_venue_invitation((select value::uuid from wq_invitation_test_ids where key='revoked'))$$, 'Super Admin can revoke a pending invitation');
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
select set_config('request.jwt.claims','{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","role":"authenticated","email":"existing@example.test"}',true);
select throws_ok($$select public.accept_venue_invitation(repeat('1',64))$$, 'P0001', 'invitation invalid or expired', 'revoked invitation cannot be accepted');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","email":"root@example.test"}',true);
insert into wq_invitation_test_ids
select 'expired', public.admin_issue_venue_invitation(value::uuid,'new@example.test',repeat('2',64),null)::text
from wq_invitation_test_ids where key='venue_d';
reset role;
update public.venue_invitations set expires_at=now()-interval '1 second' where id=(select value::uuid from wq_invitation_test_ids where key='expired');
set local role authenticated;
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',true);
select set_config('request.jwt.claims','{"sub":"bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb","role":"authenticated","email":"new@example.test"}',true);
select throws_ok($$select public.accept_venue_invitation(repeat('2',64))$$, 'P0001', 'invitation invalid or expired', 'expired invitation cannot be accepted');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","email":"root@example.test"}',true);
insert into wq_invitation_test_ids
select 'suspended', public.admin_issue_venue_invitation(value::uuid,'existing@example.test',repeat('3',64),null)::text
from wq_invitation_test_ids where key='venue_e';
select lives_ok($$select public.admin_set_venue_status((select value::uuid from wq_invitation_test_ids where key='venue_e'),'suspended')$$, 'Super Admin can suspend venue access');
select set_config('request.jwt.claim.sub','cccccccc-cccc-4ccc-8ccc-cccccccccccc',true);
select set_config('request.jwt.claims','{"sub":"cccccccc-cccc-4ccc-8ccc-cccccccccccc","role":"authenticated","email":"existing@example.test"}',true);
select throws_ok($$select public.accept_venue_invitation(repeat('3',64))$$, 'P0001', 'venue unavailable', 'suspended venue invitation cannot be accepted');

reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
select set_config('request.jwt.claims','{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated","email":"root@example.test"}',true);
insert into wq_invitation_test_ids
select 'replacement_invite', public.admin_issue_venue_invitation(value::uuid,'replacement@example.test',repeat('d',64),'cccccccc-cccc-4ccc-8ccc-cccccccccccc')::text
from wq_invitation_test_ids where key='venue_a';
select set_config('request.jwt.claim.sub','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',true);
select set_config('request.jwt.claims','{"sub":"eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee","role":"authenticated","email":"replacement@example.test"}',true);
select lives_ok($$select public.accept_venue_invitation(repeat('d',64))$$, 'primary Venue Admin reassignment completes atomically');
select is((select count(*)::integer from public.venue_memberships where venue_id=(select value::uuid from wq_invitation_test_ids where key='venue_a') and role='venue_admin' and membership_status='active'), 1, 'primary reassignment preserves exactly one active Venue Admin');

select * from finish();
rollback;

