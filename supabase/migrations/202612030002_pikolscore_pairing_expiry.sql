-- Reconcile expiry without changing court occupancy or accepted match records.
alter table pikol_internal.assignments drop constraint assignments_released_kind_check;
alter table pikol_internal.assignments add constraint assignments_released_kind_check
 check(released_kind in ('released','revoked','session_closed','expired'));

create function pikol_internal.reconcile_expired_device(device uuid) returns boolean
language plpgsql set search_path='' as $$
declare changed boolean;
begin
 perform pikol_internal.require_gate();
 perform 1 from pikol_internal.devices where id=device and expires_at<=clock_timestamp() for update;
 if not found then return false; end if;
 with expired as (
  update pikol_internal.assignments set released_at=clock_timestamp(),released_kind='expired'
  where device_id=device and released_at is null returning id
 ), canceled as (
  update pikol_internal.requests set status='canceled',decided_at=clock_timestamp()
  where device_id=device and status='pending' returning id
 )
 select exists(select from expired union all select from canceled) into changed;
 if changed then
  update pikol_internal.devices set connection_revision=connection_revision+1,updated_at=clock_timestamp() where id=device;
 end if;
 return changed;
end $$;

-- Approval already holds the venue lock. Claiming an unrelated court still
-- requires the existing device and court uniqueness constraints.
create function pikol_internal.reconcile_before_claim() returns trigger
language plpgsql set search_path='' as $$
declare expired_device uuid;
begin
 if new.released_at is not null then return new; end if;
 for expired_device in
  select a.device_id from pikol_internal.assignments a
  join pikol_internal.devices d on d.id=a.device_id
  where a.venue_id=new.venue_id and a.session_id=new.session_id and a.court_id=new.court_id
    and a.released_at is null and d.expires_at<=clock_timestamp()
 loop
  perform pikol_internal.reconcile_expired_device(expired_device);
 end loop;
 return new;
end $$;
create trigger pikol_reconcile_before_claim before insert on pikol_internal.assignments
for each row execute function pikol_internal.reconcile_before_claim();

revoke all on function pikol_internal.reconcile_expired_device(uuid),pikol_internal.reconcile_before_claim()
 from public,anon,authenticated,service_role;
