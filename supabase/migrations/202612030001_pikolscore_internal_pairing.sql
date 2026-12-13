-- Internal operations are executable only by the database owner in this phase.
create function pikol_internal.require_gate() returns void language plpgsql set search_path='' as $$
begin
 if not exists(select from public.wrenque_release_flags where flag_key='pikolscore_integration' and enabled) then
  raise exception 'Integration disabled';
 end if;
end $$;

create function pikol_internal.require_court(v uuid,s uuid,c text,g bigint,organizer boolean) returns void language plpgsql set search_path='' as $$
begin
 perform pikol_internal.require_gate();
 -- Serialize against existing controller takeover, which takes this venue lock.
 perform 1 from public.venues where id=v and venue_status='active' for update;
 if not found or not exists(select from public.venue_live_sessions l
  join public.venue_operational_state o using(venue_id)
  cross join lateral jsonb_array_elements(o.snapshot->'sessions') j
  where l.venue_id=v and l.id=s and l.session_status='active'
   and o.snapshot->>'activeSessionId'=s::text and j->>'id'=s::text
   and c ~ '^court-[1-9][0-9]{0,3}$' and substring(c from 7)::integer <= (j->>'courtCount')::integer)
 or not exists(select from public.venue_controller_ownership x where x.venue_id=v and x.generation=g and x.released_at is null
   and (not organizer or (x.owner_user_id=auth.uid() and x.owner_provider_session_id=private.current_auth_session_id() and x.lease_expires_at>clock_timestamp())))
 or (organizer and (auth.uid() is null or not private.is_verified_wrenque_session() or not private.can_operate_venue(v)
   or current_setting('pikol.selected_venue',true) is distinct from v::text)) then
  raise exception 'Court authorization denied';
 end if;
end $$;

create function pikol_internal.device_verifier(token text) returns bytea language plpgsql immutable set search_path='' as $$
begin
 if token is null or token !~ '^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$' then raise exception 'Invalid credential'; end if;
 return extensions.digest(token,'sha256');
end $$;

create function pikol_internal.code_verifier(code text) returns bytea language plpgsql set search_path='' as $$
declare secret text:=current_setting('pikol.invite_key',true);
begin
 code:=upper(regexp_replace(code,'[[:space:]-]','','g'));
 if code is null or code !~ '^[A-HJ-NP-Z2-9]{8}$' then raise exception 'Invalid invite code'; end if;
 if coalesce(secret,'') !~ '^[a-fA-F0-9]{64}$' then raise exception 'Invite verifier key unavailable'; end if;
 return extensions.hmac(convert_to(code,'UTF8'),decode(secret,'hex'),'sha256');
end $$;

create function pikol_internal.issue(v uuid,s uuid,c text,g bigint)
returns table(invitation_id uuid, token text, code text, expires_at timestamptz)
language plpgsql set search_path='' as $$
declare alphabet constant text:='ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; bytes bytea; i integer; attempt integer;
begin
 perform pikol_internal.require_court(v,s,c,g,true);
 perform pikol_internal.close_expired_invitations();
 update pikol_internal.invitations set closed_at=clock_timestamp(),closed_kind='replaced'
 where venue_id=v and session_id=s and court_id=c and closed_at is null;
 for attempt in 1..16 loop
  token:=rtrim(translate(encode(extensions.gen_random_bytes(32),'base64'),'+/','-_'),'=');
  bytes:=extensions.gen_random_bytes(8); code:='';
  for i in 0..7 loop code:=code||substr(alphabet,1+(get_byte(bytes,i)%32),1); end loop;
  expires_at:=clock_timestamp()+interval '5 minutes';
  insert into pikol_internal.invitations(venue_id,session_id,court_id,controller_generation,qr_verifier,code_verifier,expires_at)
  values(v,s,c,g,extensions.digest(token,'sha256'),pikol_internal.code_verifier(code),expires_at)
  on conflict do nothing returning id into invitation_id;
  if found then return next; return; end if;
 end loop;
 raise exception 'Unable to allocate invitation';
end $$;

create function pikol_internal.find_invitation(qr text,code text) returns pikol_internal.invitations
language plpgsql set search_path='' as $$
declare result pikol_internal.invitations; verifier bytea;
begin
 perform pikol_internal.require_gate();
 if num_nonnulls(qr,code)<>1 then raise exception 'Exactly one selector required'; end if;
 if code is not null then
  verifier:=pikol_internal.code_verifier(code);
  select * into result from pikol_internal.invitations where code_verifier=verifier
  order by (closed_at is null) desc,created_at desc,id limit 1;
 else
  if length(qr) not between 32 and 512 or qr !~ '^[A-Za-z0-9_-]+$' then raise exception 'Invalid invitation'; end if;
  select * into result from pikol_internal.invitations where qr_verifier=extensions.digest(qr,'sha256');
 end if;
 if result.id is null then raise exception 'Invalid invitation'; end if;
 return result;
end $$;

create function pikol_internal.preview(qr text,code text)
returns table(venue_id uuid,session_id uuid,court_id text,expires_at timestamptz) language plpgsql set search_path='' as $$
declare i pikol_internal.invitations;
begin
 i:=pikol_internal.find_invitation(qr,code);
 perform pikol_internal.require_court(i.venue_id,i.session_id,i.court_id,i.controller_generation,false);
 select * into i from pikol_internal.invitations x where x.id=i.id for update;
 if i.closed_at is not null or i.expires_at<=clock_timestamp() then raise exception 'Invalid invitation'; end if;
 return query select i.venue_id,i.session_id,i.court_id,i.expires_at;
end $$;

create function pikol_internal.redeem(token text,qr text,code text,key text,name text) returns uuid
language plpgsql set search_path='' as $$
declare i pikol_internal.invitations; d pikol_internal.devices; r pikol_internal.requests;
 verifier bytea:=pikol_internal.device_verifier(token); payload bytea;
begin
 if coalesce(length(key),0) not between 1 and 128 or coalesce(length(btrim(name)),0) not between 1 and 80 or name ~ '[[:cntrl:]]' then
  raise exception 'Invalid request';
 end if;
 i:=pikol_internal.find_invitation(qr,code);
 perform pikol_internal.require_court(i.venue_id,i.session_id,i.court_id,i.controller_generation,false);
 select * into i from pikol_internal.invitations x where x.id=i.id for update;
 payload:=extensions.digest(jsonb_build_array(i.id,btrim(name),case when qr is null then 'code' else 'qr' end)::text,'sha256');
 select * into d from pikol_internal.devices where credential_verifier=verifier for update;
 if d.id is not null then
  if d.revoked_at is not null or d.expires_at<=clock_timestamp() then raise exception 'Device denied'; end if;
  select * into r from pikol_internal.requests where device_id=d.id and request_key=key;
  if found then
   if r.payload_hash<>payload then raise exception 'Request key reused'; end if;
   return r.id;
  end if;
 end if;
 if i.closed_at is not null or i.expires_at<=clock_timestamp() then raise exception 'Invalid invitation'; end if;
 if d.id is null then
  insert into pikol_internal.devices(credential_verifier,issued_at,expires_at)
  values(verifier,clock_timestamp(),clock_timestamp()+interval '12 hours')
  on conflict(credential_verifier) do nothing;
  select * into strict d from pikol_internal.devices where credential_verifier=verifier for update;
  if d.revoked_at is not null or d.expires_at<=clock_timestamp() then raise exception 'Device denied'; end if;
 end if;
 update pikol_internal.invitations set closed_at=clock_timestamp(),closed_kind='redeemed' where id=i.id;
 insert into pikol_internal.requests(request_key,device_id,invitation_id,venue_id,session_id,court_id,controller_generation,display_name,payload_hash)
 values(key,d.id,i.id,i.venue_id,i.session_id,i.court_id,i.controller_generation,btrim(name),payload) returning id into r.id;
 update pikol_internal.devices set connection_revision=connection_revision+1,updated_at=clock_timestamp() where id=d.id;
 return r.id;
end $$;

create function pikol_internal.decide(request uuid,approve boolean) returns uuid
language plpgsql set search_path='' as $$
declare r pikol_internal.requests; a uuid;
begin
 select * into strict r from pikol_internal.requests where id=request;
 perform pikol_internal.require_court(r.venue_id,r.session_id,r.court_id,r.controller_generation,true);
 select * into strict r from pikol_internal.requests where id=request for update;
 perform 1 from pikol_internal.devices d where d.id=r.device_id and d.revoked_at is null and d.expires_at>clock_timestamp() for update;
 if not found or r.status<>'pending' or approve is null then raise exception 'Request no longer eligible'; end if;
 if approve then
  insert into pikol_internal.assignments(request_id,device_id,venue_id,session_id,court_id,generation,controller_generation,approved_by)
  select r.id,r.device_id,r.venue_id,r.session_id,r.court_id,d.connection_revision+1,r.controller_generation,auth.uid()
  from pikol_internal.devices d where d.id=r.device_id returning id into a;
 end if;
 update pikol_internal.requests set status=case when approve then 'approved' else 'rejected' end,decided_at=clock_timestamp(),decided_by=auth.uid() where id=r.id;
 update pikol_internal.devices set connection_revision=connection_revision+1,updated_at=clock_timestamp() where id=r.device_id;
 return a;
end $$;

create function pikol_internal.release_target(token text,target uuid,expected_generation bigint,key text) returns void
language plpgsql set search_path='' as $$
declare d pikol_internal.devices; a pikol_internal.assignments; r pikol_internal.requests;
 verifier bytea:=pikol_internal.device_verifier(token); payload bytea;
 prior pikol_internal.receipts; v uuid; s uuid; c text; g bigint;
begin
 if target is null or coalesce(length(key),0) not between 1 and 128 then raise exception 'Invalid release target'; end if;
 select * into strict d from pikol_internal.devices where credential_verifier=verifier and revoked_at is null and expires_at>clock_timestamp();
 if expected_generation is null then
  select * into strict r from pikol_internal.requests where id=target and device_id=d.id;
  v:=r.venue_id;s:=r.session_id;c:=r.court_id;g:=r.controller_generation;
 else
  select * into strict a from pikol_internal.assignments where id=target and device_id=d.id and generation=expected_generation;
  v:=a.venue_id;s:=a.session_id;c:=a.court_id;g:=a.controller_generation;
 end if;
 perform pikol_internal.require_court(v,s,c,g,false);
 perform 1 from pikol_internal.devices where id=d.id and revoked_at is null and expires_at>clock_timestamp() for update;
 if not found then raise exception 'Device denied'; end if;
 payload:=extensions.digest(jsonb_build_array(target,expected_generation)::text,'sha256');
 select * into prior from pikol_internal.receipts where device_id=d.id and action_key=key;
 if found then
  if prior.payload_hash<>payload then raise exception 'Action key reused'; end if;
  return;
 end if;
 if expected_generation is null then
  update pikol_internal.requests set status='canceled',decided_at=clock_timestamp() where id=r.id and status='pending';
 else
  update pikol_internal.assignments set released_at=clock_timestamp(),released_kind='released' where id=a.id and released_at is null;
 end if;
 if not found then raise exception 'Stale release target'; end if;
 insert into pikol_internal.receipts(action_key,device_id,venue_id,session_id,court_id,assignment_id,assignment_generation,payload_hash,outcome)
 values(key,d.id,v,s,c,a.id,expected_generation,payload,'released');
 update pikol_internal.devices set connection_revision=connection_revision+1,updated_at=clock_timestamp() where id=d.id;
end $$;

create function pikol_internal.revoke_assignment(target uuid,expected_generation bigint) returns void
language plpgsql set search_path='' as $$
declare a pikol_internal.assignments;
begin
 select * into strict a from pikol_internal.assignments where id=target and generation=expected_generation;
 perform pikol_internal.require_court(a.venue_id,a.session_id,a.court_id,a.controller_generation,true);
 update pikol_internal.assignments set released_at=clock_timestamp(),released_kind='revoked' where id=a.id and released_at is null;
 if found then
  update pikol_internal.devices set connection_revision=connection_revision+1,updated_at=clock_timestamp() where id=a.device_id;
 end if;
end $$;

create function pikol_internal.authorized_assignment(token text,target uuid,g bigint) returns uuid
language plpgsql set search_path='' as $$
declare a pikol_internal.assignments; verifier bytea:=pikol_internal.device_verifier(token);
begin
 select x.* into strict a from pikol_internal.assignments x join pikol_internal.devices d on d.id=x.device_id
 where d.credential_verifier=verifier and x.id=target and x.generation=g;
 perform pikol_internal.require_court(a.venue_id,a.session_id,a.court_id,a.controller_generation,false);
 perform 1 from pikol_internal.assignments x join pikol_internal.devices d on d.id=x.device_id
 where x.id=a.id and x.released_at is null and d.revoked_at is null and d.expires_at>clock_timestamp()
 for update of d;
 if not found then raise exception 'Device denied'; end if;
 return a.id;
end $$;

create function pikol_internal.on_controller_change() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update pikol_internal.invitations set closed_at=clock_timestamp(),closed_kind='revoked'
 where venue_id=new.venue_id and controller_generation=old.generation and closed_at is null;
 with revoked as (
  update pikol_internal.assignments set released_at=clock_timestamp(),released_kind='revoked'
  where venue_id=new.venue_id and controller_generation=old.generation and released_at is null returning device_id
 ), canceled as (
  update pikol_internal.requests set status='canceled',decided_at=clock_timestamp()
  where venue_id=new.venue_id and controller_generation=old.generation and status='pending' returning device_id
 )
 update pikol_internal.devices set connection_revision=connection_revision+1,updated_at=clock_timestamp()
 where id in (select device_id from revoked union select device_id from canceled);
 return new;
end $$;
create trigger pikol_controller_generation_changed after update of generation on public.venue_controller_ownership
for each row when (old.generation is distinct from new.generation) execute function pikol_internal.on_controller_change();

revoke all on all functions in schema pikol_internal from public, anon, authenticated, service_role;

