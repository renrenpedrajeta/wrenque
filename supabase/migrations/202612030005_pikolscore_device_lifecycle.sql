create or replace function pikol_internal.runtime_device(op text,token text,target uuid default null,generation bigint default null,action_key text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d pikol_internal.devices; verifier bytea; lifecycle text;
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
 -- Prefer current connections, then the most recently changed terminal record.
 select case
   when a.id is not null then coalesce(a.released_kind,'approved')
   when r.status='canceled' then 'unpaired'
   else r.status
 end into lifecycle
 from pikol_internal.requests r
 left join pikol_internal.assignments a on a.request_id=r.id
 where r.device_id=d.id
 order by (a.id is not null and a.released_at is null) desc,
          (r.status='pending') desc,
          greatest(a.released_at,a.approved_at,r.decided_at,r.created_at) desc,
          r.created_at desc,r.id desc
 limit 1;
 return jsonb_build_object('status',coalesce(lifecycle,'unpaired'),'revision',d.connection_revision);
end $$;
