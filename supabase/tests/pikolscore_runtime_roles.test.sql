begin;
set local search_path=extensions,public;
select plan(24);
create temp view role_matrix as select unnest(array['anon','authenticated','service_role','pikol_organizer_runtime','pikol_pairing_runtime','pikol_limiter_writer']) as role_name;
select ok(not exists(select from pg_class c where c.relnamespace='pikol_internal'::regnamespace and c.relkind='r'
 and has_table_privilege(role_name,c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES')),role_name||' has no private table privileges') from role_matrix;
select ok(not pg_has_role(role_name,'postgres','MEMBER') and not pg_has_role(role_name,'supabase_admin','MEMBER'),role_name||' has no owner membership') from role_matrix;
select ok(not exists(select from pg_proc p where p.pronamespace='pikol_internal'::regnamespace
 and (has_schema_privilege(role_name,p.pronamespace,'usage') and has_function_privilege(role_name,p.oid,'execute'))
 is distinct from (case role_name when 'pikol_pairing_runtime' then p.proname in ('runtime_invitation','runtime_device')
 when 'pikol_organizer_runtime' then p.proname='runtime_organizer' when 'pikol_limiter_writer' then p.proname='charge' else false end)),role_name||' exact callable function allowlist') from role_matrix;
select ok(not exists(select from pg_foreign_server where srvname='pikol_limiter_link' and has_server_privilege(role_name,oid,'usage')),role_name||' cannot use private limiter mapping') from role_matrix;
select * from finish();
rollback;
