create role pikol_organizer_runtime nologin noinherit;
grant usage on schema pikol_internal to pikol_organizer_runtime;

create table pikol_internal.organizer_signing_key (
 singleton boolean primary key check(singleton),
 secret pikol_internal.verifier not null
);
alter table pikol_internal.organizer_signing_key enable row level security;
revoke all on pikol_internal.organizer_signing_key from public,anon,authenticated,service_role,pikol_organizer_runtime,pikol_pairing_runtime,pikol_limiter_writer;

-- The application-side signer must derive actor, provider session and selected
-- venue from verified Wrenque auth, never from client-supplied operation arguments.
-- Sign the exact UTF-8 JSON including operation, target and expiration.
create function pikol_internal.runtime_organizer(body text, signature bytea)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 k bytea; message jsonb; result jsonb; action text; v uuid; s uuid; c text; g bigint; target uuid;
 old_sub text:=current_setting('request.jwt.claim.sub',true);
 old_claims text:=current_setting('request.jwt.claims',true);
 old_venue text:=current_setting('pikol.selected_venue',true);
 deadline numeric; now_seconds numeric:=extract(epoch from clock_timestamp());
begin
 perform pikol_internal.require_gate();
 select secret into k from pikol_internal.organizer_signing_key where singleton;
 if k is null or signature is null or body is null or octet_length(body)>4096 or
    extensions.digest(signature,'sha256') is distinct from
    extensions.digest(extensions.hmac(convert_to(body,'UTF8'),k,'sha256'),'sha256') then
  raise exception 'Organizer attestation denied';
 end if;
 message:=body::jsonb;
 deadline:=(message->>'exp')::numeric;
 if deadline is null or deadline<=now_seconds or deadline>now_seconds+30 or
    message->>'aud' is distinct from 'wrenque-pikol-organizer' then raise exception 'Organizer attestation denied'; end if;
 action:=message->>'op';v:=(message->>'venue')::uuid;s:=(message->>'session')::uuid;
 c:=message->>'court';g:=(message->>'generation')::bigint;target:=(message->>'target')::uuid;
 perform set_config('request.jwt.claim.sub',(message->>'actor')::uuid::text,true);
 perform set_config('request.jwt.claims',jsonb_build_object('session_id',(message->>'provider_session')::uuid)::text,true);
 perform set_config('pikol.selected_venue',v::text,true);
 perform pikol_internal.require_court(v,s,c,g,true);
 case action
 when 'issue' then
  select to_jsonb(i) into result from pikol_internal.issue(v,s,c,g) i;
 when 'status' then
  select jsonb_build_object('connected',exists(select from pikol_internal.assignments a
    join pikol_internal.devices d on d.id=a.device_id
    where a.venue_id=v and a.session_id=s and a.court_id=c and a.controller_generation=g
      and a.released_at is null and d.revoked_at is null and d.expires_at>clock_timestamp()),
    'pending',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'name',r.display_name) order by r.created_at,r.id)
     from pikol_internal.requests r join pikol_internal.devices d on d.id=r.device_id
     where r.venue_id=v and r.session_id=s and r.court_id=c and r.controller_generation=g and r.status='pending'
       and d.revoked_at is null and d.expires_at>clock_timestamp()),'[]'::jsonb)) into result;
 when 'approve','reject' then
  if not exists(select from pikol_internal.requests r where r.id=target and r.venue_id=v and r.session_id=s
   and r.court_id=c and r.controller_generation=g) then raise exception 'Organizer target denied'; end if;
  result:=jsonb_build_object('assignment_id',pikol_internal.decide(target,action='approve'));
 when 'revoke' then
  if not exists(select from pikol_internal.assignments a where a.id=target and a.venue_id=v and a.session_id=s
   and a.court_id=c and a.controller_generation=g) then raise exception 'Organizer target denied'; end if;
  perform pikol_internal.revoke_assignment(target,(message->>'assignment_generation')::bigint);
  result:='{}'::jsonb;
 else raise exception 'Organizer operation denied';
 end case;
 perform set_config('request.jwt.claim.sub',coalesce(old_sub,''),true);
 perform set_config('request.jwt.claims',coalesce(old_claims,''),true);
 perform set_config('pikol.selected_venue',coalesce(old_venue,''),true);
 return result;
end $$;

create function pikol_internal.runtime_device(op text,token text,target uuid default null,generation bigint default null,action_key text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d pikol_internal.devices; verifier bytea;
begin
 perform pikol_internal.require_gate();
 verifier:=pikol_internal.device_verifier(token);
 if op='release' and generation is not null or op='cancel' and generation is null then
  perform pikol_internal.release_target(token,target,generation,action_key);
 elsif op is distinct from 'status' then raise exception 'Device operation denied'; end if;
 select * into d from pikol_internal.devices where credential_verifier=verifier;
 if d.id is null then return '{"status":"unknown"}'; end if;
 if d.revoked_at is not null then return jsonb_build_object('status','revoked','revision',d.connection_revision); end if;
 if d.expires_at<=clock_timestamp() then
  perform pikol_internal.reconcile_expired_device(d.id);
  select * into strict d from pikol_internal.devices where id=d.id;
  return jsonb_build_object('status','expired','revision',d.connection_revision);
 end if;
 return jsonb_build_object('status','recognized','revision',d.connection_revision);
end $$;

revoke all on function pikol_internal.runtime_organizer(text,bytea),
 pikol_internal.runtime_device(text,text,uuid,bigint,text) from public,anon,authenticated,service_role;
grant execute on function pikol_internal.runtime_organizer(text,bytea) to pikol_organizer_runtime;
grant execute on function pikol_internal.runtime_device(text,text,uuid,bigint,text) to pikol_pairing_runtime;
