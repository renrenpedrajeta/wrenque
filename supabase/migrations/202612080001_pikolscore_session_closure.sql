create function pikol_internal.close_session_connections() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 update pikol_internal.invitations set closed_at=clock_timestamp(),closed_kind='revoked'
 where venue_id=new.venue_id and session_id=new.id and closed_at is null;
 with released as (
  update pikol_internal.assignments set released_at=clock_timestamp(),released_kind='session_closed'
  where venue_id=new.venue_id and session_id=new.id and released_at is null returning device_id
 ), canceled as (
  update pikol_internal.requests set status='canceled',decided_at=clock_timestamp()
  where venue_id=new.venue_id and session_id=new.id and status='pending' returning device_id
 )
 update pikol_internal.devices set connection_revision=connection_revision+1,updated_at=clock_timestamp()
 where id in (select device_id from released union select device_id from canceled);
 return new;
end $$;
revoke all on function pikol_internal.close_session_connections() from public,anon,authenticated,service_role;
create trigger pikol_session_closed after update of session_status on public.venue_live_sessions
for each row when (new.session_status in ('ended','archived') and old.session_status not in ('ended','archived'))
execute function pikol_internal.close_session_connections();
