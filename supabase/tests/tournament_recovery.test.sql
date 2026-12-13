begin;
set local search_path=extensions,public;
select plan(9);
set local request.jwt.claim.sub='11111111-1111-4111-8111-111111111111';
set local wrenque.recovery_generation='4';
set local wrenque.recovery_operation='round_robin_cancel';
create temporary table recovery as select '{"rules":{"target":11,"margin":2},"records":{"T/1/1":{"status":"live","started":100,"court":1}}}'::jsonb as live;
alter table recovery add column canceled jsonb, add column orig jsonb, add column corrected jsonb;
update recovery set canceled=jsonb_set(live,'{records}','{}') || jsonb_build_object('audit',jsonb_build_array(jsonb_build_object(
 'id',gen_random_uuid(),'match','T/1/1','before',live#>'{records,T/1/1}','after',null,'at',floor(extract(epoch from clock_timestamp())*1000),
 'actor',auth.uid(),'generation',4,'reason','Incorrect match started','explanation','')));
select lives_ok('select private.guard_tournament_play(live,canceled) from recovery','confirmed cancel');
select throws_ok($q$select private.guard_tournament_play(live,jsonb_set(canceled,'{audit,0,actor}','"other"')) from recovery$q$,'P0001','Invalid recovery audit.','actor verified');
select throws_ok($q$select private.guard_tournament_play(live,jsonb_set(canceled,'{audit,0,generation}','5')) from recovery$q$,'P0001','Invalid recovery audit.','generation verified');
select throws_ok($q$select private.guard_tournament_play(live,jsonb_set(canceled,'{audit,0,reason}','"Other"')) from recovery$q$,'P0001','Invalid cancellation.','Other requires explanation');
select throws_ok($q$select private.guard_tournament_play(canceled,canceled-'audit') from recovery$q$,'P0001','Audit history is append only.','cannot erase history');
select throws_ok($q$select private.guard_tournament_play(canceled,jsonb_set(canceled,'{records}',live->'records')) from recovery$q$,'P0001','Execution generation reused.','old execution rejected');
update recovery set orig=jsonb_set(live,'{records,T/1/1}',(live#>'{records,T/1/1}')||'{"status":"completed","a":11,"b":7,"winner":"A","finished":200}');
update recovery set corrected=jsonb_set(orig,'{records,T/1/1}',(orig#>'{records,T/1/1}')||'{"a":7,"b":11,"winner":"B"}');
update recovery set corrected=corrected||jsonb_build_object('audit',jsonb_build_array((canceled#>'{audit,0}')||jsonb_build_object('before',orig#>'{records,T/1/1}','after',corrected#>'{records,T/1/1}','reason','Score sheet review')));
select throws_ok('select private.guard_tournament_play(orig,corrected) from recovery','P0001','Recovery operation required.','ordinary writes cannot assert corrections');
set local wrenque.recovery_operation='round_robin_correct';
select lives_ok('select private.guard_tournament_play(orig,corrected) from recovery','audited correction');
select throws_ok($q$select private.guard_tournament_play(orig,jsonb_set(corrected,'{records,T/1/2}','{}')) from recovery$q$,'P0001','Invalid recovery audit.','cannot change another match');
select * from finish();
rollback;
