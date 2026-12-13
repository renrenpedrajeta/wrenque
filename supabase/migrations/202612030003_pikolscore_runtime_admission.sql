-- Dedicated database principals. Deployment provisions LOGIN members separately.
create role pikol_pairing_runtime nologin noinherit;
create role pikol_limiter_writer nologin noinherit;
create extension if not exists dblink with schema extensions;
-- DBA provisions the private pikol_limiter_link server and owner mapping.


create table pikol_internal.runtime_secrets (
 singleton boolean primary key check(singleton),
 invite_key text not null check(invite_key ~ '^[a-fA-F0-9]{64}$')
);
alter table pikol_internal.runtime_secrets enable row level security;
revoke all on pikol_internal.runtime_secrets from public,anon,authenticated,service_role,pikol_pairing_runtime,pikol_limiter_writer;

create table pikol_internal.rate_limits (
 dimension text primary key, allowance integer not null check(allowance between 1 and 10000)
);
insert into pikol_internal.rate_limits values
 ('aggregate',240),('operation',160),('device',20),('manual',12),('redemption',8);
create table pikol_internal.rate_buckets (
 bucket_minute bigint not null, dimension text not null,
 lookup_key pikol_internal.verifier not null, attempts integer not null check(attempts>0),
 primary key(bucket_minute,dimension,lookup_key)
);
alter table pikol_internal.rate_limits enable row level security;
alter table pikol_internal.rate_buckets enable row level security;
revoke all on pikol_internal.rate_limits,pikol_internal.rate_buckets from public,anon,authenticated,service_role,pikol_pairing_runtime,pikol_limiter_writer;

create function pikol_internal.charge(op text,device bytea,selector bytea,manual boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare minute bigint; n integer; lim integer; scope text; k bytea;
begin
 perform pikol_internal.require_gate();
 if op not in ('preview','redeem') or op is null or octet_length(device) is distinct from 32
 or octet_length(selector) is distinct from 32 or manual is null then raise exception 'Invalid admission'; end if;
 -- Aggregate admission serializes all admissions before per-key allocation.
 perform pg_advisory_xact_lock(18372844);
 minute:=floor(extract(epoch from clock_timestamp())/60);
 delete from pikol_internal.rate_buckets where bucket_minute < minute-1;
 foreach scope in array array['aggregate','operation','device','manual','redemption'] loop
  if (scope='manual' and not manual) or (scope='redemption' and op<>'redeem') then continue; end if;
  k:=case scope when 'aggregate' then extensions.digest('all','sha256')
   when 'operation' then extensions.digest(op,'sha256')
   when 'device' then extensions.digest(device||convert_to(op,'UTF8'),'sha256') else selector end;
  select allowance into strict lim from pikol_internal.rate_limits where dimension=scope;
  insert into pikol_internal.rate_buckets values(minute,scope,k,1)
  on conflict (bucket_minute,dimension,lookup_key) do update
  set attempts=least(pikol_internal.rate_buckets.attempts+1,10001) returning attempts into n;
  if n>lim then return false; end if;
 end loop;
 return true;
end $$;

create function pikol_internal.runtime_invitation(op text,token text,qr text,code text,request_key text default null,display_name text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d bytea; selector bytea; trusted_key text; prior_key text; allowed boolean; statement text; result jsonb; link_name text;
begin
 perform pikol_internal.require_gate();
 if op not in ('preview','redeem') or op is null or num_nonnulls(qr,code)<>1 or
    coalesce(length(qr),0)>512 or coalesce(length(code),0)>64 then raise exception 'Invalid request'; end if;
 d:=pikol_internal.device_verifier(token);
 -- HMAC keys remain in trusted transaction settings and never go over the limiter link.
 if code is not null then
  select invite_key into trusted_key from pikol_internal.runtime_secrets where singleton;
  if trusted_key is null then raise exception 'Pairing admission unavailable'; end if;
  prior_key:=current_setting('pikol.invite_key',true);
  perform set_config('pikol.invite_key',trusted_key,true);
  if upper(regexp_replace(code,'[[:space:]-]','','g')) ~ '^[A-HJ-NP-Z2-9]{8}$' then
   selector:=pikol_internal.code_verifier(code);
  else selector:=extensions.digest('invalid-manual','sha256'); end if;
 else selector:=extensions.digest(qr,'sha256'); end if;
 statement:=format('select pikol_internal.charge(%L,%L::bytea,%L::bytea,%L::boolean)',op,d,selector,code is not null);
 begin
  -- The remote statement autocommits independently before local invitation validation.
  link_name:=gen_random_uuid()::text;
  perform extensions.dblink_connect(link_name,'pikol_limiter_link');
  select x.allowed into strict allowed from extensions.dblink(link_name,statement) as x(allowed boolean);
  perform extensions.dblink_disconnect(link_name);
 exception when others then
  if link_name=any(extensions.dblink_get_connections()) then perform extensions.dblink_disconnect(link_name); end if;
  raise exception 'Pairing admission unavailable';
 end;
 if allowed is distinct from true then raise exception 'Pairing admission denied'; end if;
 if op='preview' then
  select to_jsonb(p) into result from pikol_internal.preview(qr,code) p;
 else
  result:=jsonb_build_object('request_id',pikol_internal.redeem(token,qr,code,request_key,display_name));
 end if;
 if code is not null then perform set_config('pikol.invite_key',coalesce(prior_key,''),true); end if;
 return result;
end $$;

revoke all on function pikol_internal.charge(text,bytea,bytea,boolean),
 pikol_internal.runtime_invitation(text,text,text,text,text,text) from public,anon,authenticated,service_role;
grant usage on schema pikol_internal to pikol_pairing_runtime,pikol_limiter_writer;
grant execute on function pikol_internal.charge(text,bytea,bytea,boolean) to pikol_limiter_writer;
grant execute on function pikol_internal.runtime_invitation(text,text,text,text,text,text) to pikol_pairing_runtime;





