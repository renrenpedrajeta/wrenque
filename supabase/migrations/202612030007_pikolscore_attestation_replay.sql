create table pikol_internal.organizer_receipts (
 signature_digest pikol_internal.verifier primary key,
 expires_at timestamptz not null
);
alter table pikol_internal.organizer_receipts enable row level security;
revoke all on pikol_internal.organizer_receipts from public,anon,authenticated,service_role,
 pikol_organizer_runtime,pikol_pairing_runtime,pikol_limiter_writer;
create or replace function pikol_internal.runtime_organizer(body text, signature bytea)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 k bytea; message jsonb; result jsonb; action text; v uuid; s uuid; c text; g bigint; target uuid;
 old_sub text:=current_setting('request.jwt.claim.sub',true);
 old_claims text:=current_setting('request.jwt.claims',true);
 old_venue text:=current_setting('pikol.selected_venue',true);
 prior_key text:=current_setting('pikol.invite_key',true);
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
 if deadline<=extract(epoch from clock_timestamp()) then raise exception 'Organizer attestation denied'; end if;
 if action <> 'status' then
  delete from pikol_internal.organizer_receipts where expires_at <= clock_timestamp();
  insert into pikol_internal.organizer_receipts(signature_digest,expires_at)
  values(extensions.digest(signature,'sha256'),to_timestamp(deadline::double precision))
  on conflict do nothing;
  if not found then raise exception 'Organizer operation already processed'; end if;
 end if;
 case action
 when 'issue' then
  perform set_config('pikol.invite_key',(select sec.invite_key from pikol_internal.runtime_secrets sec where sec.singleton),true);
  select to_jsonb(i) into result from pikol_internal.issue(v,s,c,g) i;
  perform set_config('pikol.invite_key',coalesce(prior_key,''),true);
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


