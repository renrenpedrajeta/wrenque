-- Prompt 6C login-flow simplification: let the signed-in user cancel an
-- unverified device challenge when choosing a different account.
create or replace function public.cancel_device_login_challenge(p_challenge_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  auth_session uuid := private.current_auth_session_id();
  cancelled_id uuid;
begin
  if actor is null or auth_session is null then
    raise exception 'Authenticated sign-in required.';
  end if;
  if not exists (
    select 1 from public.profiles
    where user_id = actor and account_status = 'active'
  ) then
    raise exception 'Active account required.';
  end if;
  if not exists (
    select 1 from auth.users
    where id = actor and email_confirmed_at is not null
  ) then
    raise exception 'Confirmed account email required.';
  end if;

  update public.device_login_challenges
  set invalidated_at = now()
  where id = p_challenge_id
    and user_id = actor
    and consumed_at is null
    and invalidated_at is null
    and expires_at > now()
  returning id into cancelled_id;

  if cancelled_id is null then
    return false;
  end if;

  insert into public.security_audit_events(actor_user_id,event_type,target_type,target_id)
  values(actor,'auth.device_challenge.cancelled','login_challenge',cancelled_id::text);
  return true;
end;
$$;

revoke all on function public.cancel_device_login_challenge(uuid) from public, anon;
grant execute on function public.cancel_device_login_challenge(uuid) to authenticated;
