-- Password sessions are not usable by application routes until registered by
-- a recognized device or verified with the one-time email challenge.

create table public.device_login_challenges (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) on delete cascade,
  code_hmac_sha256 text not null check (code_hmac_sha256 ~ '^[0-9a-f]{64}$'),
  attempts smallint not null default 0 check (attempts between 0 and 5),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  invalidated_at timestamptz
);
create index device_login_challenges_user_created_idx
  on public.device_login_challenges(user_id,created_at desc);
alter table public.device_login_challenges enable row level security;
revoke all on table public.device_login_challenges from public,anon,authenticated;

create or replace function private.current_auth_session_id()
returns uuid language sql stable security definer set search_path = ''
as $$ select nullif(auth.jwt()->>'session_id','')::uuid; $$;
revoke all on function private.current_auth_session_id() from public,anon;
grant execute on function private.current_auth_session_id() to authenticated;

create or replace function public.begin_device_login_challenge(p_code_hmac_sha256 text)
returns uuid language plpgsql security definer set search_path = ''
as $$
declare current_user_id uuid := auth.uid(); new_id uuid; recent_count integer; daily_count integer; verified_email timestamptz;
begin
  if current_user_id is null then raise exception 'authentication required'; end if;
  if p_code_hmac_sha256 !~ '^[0-9a-f]{64}$' then raise exception 'invalid challenge'; end if;
  perform 1 from public.profiles where user_id=current_user_id and account_status='active' for update;
  if not found then raise exception 'account unavailable'; end if;
  select email_confirmed_at into verified_email from auth.users where id=current_user_id;
  if verified_email is null then raise exception 'verified email required'; end if;
  select count(*) into recent_count from public.device_login_challenges
    where user_id=current_user_id and created_at > now()-interval '15 minutes';
  select count(*) into daily_count from public.device_login_challenges
    where user_id=current_user_id and created_at > now()-interval '24 hours';
  if recent_count >= 3 or daily_count >= 10 then raise exception 'challenge request rate limited'; end if;
  update public.device_login_challenges set invalidated_at=now()
    where user_id=current_user_id and consumed_at is null and invalidated_at is null;
  insert into public.device_login_challenges(user_id,code_hmac_sha256,expires_at)
    values(current_user_id,p_code_hmac_sha256,now()+interval '10 minutes') returning id into new_id;
  insert into public.security_audit_events(actor_user_id,event_type,target_type,target_id,details)
    values(current_user_id,'auth.device_challenge.issued','login_challenge',new_id::text,'{"delivery":"email"}'::jsonb);
  return new_id;
end;
$$;

create or replace function public.register_trusted_device_session(p_device_key_sha256 text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare current_user_id uuid := auth.uid(); current_session_id uuid := private.current_auth_session_id(); device_id uuid; session_expiry timestamptz;
begin
  if current_user_id is null or current_session_id is null then return false; end if;
  if p_device_key_sha256 !~ '^[0-9a-f]{64}$' then return false; end if;
  if not exists(select 1 from public.profiles where user_id=current_user_id and account_status='active') then return false; end if;
  select id into device_id from public.trusted_devices where user_id=current_user_id
    and device_key_sha256=p_device_key_sha256 and revoked_at is null and expires_at>now();
  if device_id is null then return false; end if;
  session_expiry := now()+interval '30 days';
  insert into public.user_sessions(provider_session_id,user_id,trusted_device_id,expires_at)
    values(current_session_id,current_user_id,device_id,session_expiry);
  insert into public.security_audit_events(actor_user_id,event_type,target_type,target_id)
    values(current_user_id,'auth.login.trusted_device','trusted_device',device_id::text);
  return true;
exception when unique_violation then
  return false;
end;
$$;

create or replace function public.verify_device_login_challenge(
  p_challenge_id uuid, p_code_hmac_sha256 text, p_remember_device_sha256 text default null
) returns boolean language plpgsql security definer set search_path = ''
as $$
declare current_user_id uuid := auth.uid(); current_session_id uuid := private.current_auth_session_id();
  challenge public.device_login_challenges%rowtype; new_device_id uuid; current_attempt smallint;
begin
  if current_user_id is null or current_session_id is null then return false; end if;
  if p_code_hmac_sha256 !~ '^[0-9a-f]{64}$' then return false; end if;
  if p_remember_device_sha256 is not null and p_remember_device_sha256 !~ '^[0-9a-f]{64}$' then return false; end if;
  if not exists(select 1 from public.profiles where user_id=current_user_id and account_status='active') then return false; end if;
  select * into challenge from public.device_login_challenges
    where id=p_challenge_id and user_id=current_user_id for update;
  if not found or challenge.consumed_at is not null or challenge.invalidated_at is not null
     or challenge.expires_at<=now() or challenge.attempts>=5 then return false; end if;
  if challenge.code_hmac_sha256<>p_code_hmac_sha256 then
    current_attempt := challenge.attempts+1;
    update public.device_login_challenges set attempts=current_attempt,
      invalidated_at=case when current_attempt>=5 then now() else null end where id=challenge.id;
    insert into public.security_audit_events(actor_user_id,event_type,target_type,target_id,details)
      values(current_user_id,'auth.device_challenge.failed','login_challenge',challenge.id::text,
        jsonb_build_object('attempt',current_attempt));
    return false;
  end if;
  update public.device_login_challenges set consumed_at=now() where id=challenge.id;
  if p_remember_device_sha256 is not null then
    insert into public.trusted_devices(user_id,device_key_sha256,display_label,expires_at)
      values(current_user_id,p_remember_device_sha256,'Remembered browser',now()+interval '30 days')
      returning id into new_device_id;
  end if;
  insert into public.user_sessions(provider_session_id,user_id,trusted_device_id,expires_at)
    values(current_session_id,current_user_id,new_device_id,now()+interval '30 days');
  insert into public.security_audit_events(actor_user_id,event_type,target_type,target_id,details)
    values(current_user_id,'auth.device_challenge.verified','login_challenge',challenge.id::text,
      jsonb_build_object('device_remembered',p_remember_device_sha256 is not null));
  return true;
exception when unique_violation then
  return false;
end;
$$;

create or replace function public.revoke_trusted_device(p_device_id uuid)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare current_user_id uuid := auth.uid();
begin
  if current_user_id is null or not exists(select 1 from public.profiles where user_id=current_user_id and account_status='active') then
    raise exception 'active account required';
  end if;
  update public.trusted_devices set revoked_at=now()
    where id=p_device_id and user_id=current_user_id and revoked_at is null;
  if not found then return false; end if;
  update public.user_sessions set revoked_at=now()
    where trusted_device_id=p_device_id and user_id=current_user_id and revoked_at is null;
  insert into public.security_audit_events(actor_user_id,event_type,target_type,target_id)
    values(current_user_id,'auth.trusted_device.revoked','trusted_device',p_device_id::text);
  return true;
end;
$$;

create or replace function public.revoke_current_auth_session()
returns void language plpgsql security definer set search_path = ''
as $$
declare current_user_id uuid := auth.uid(); current_session_id uuid := private.current_auth_session_id();
begin
  if current_user_id is null or current_session_id is null then return; end if;
  update public.user_sessions set revoked_at=now()
    where provider_session_id=current_session_id and user_id=current_user_id and revoked_at is null;
  insert into public.security_audit_events(actor_user_id,event_type,target_type,target_id)
    values(current_user_id,'auth.session.revoked','session',current_session_id::text);
end;
$$;

create or replace function public.revoke_sessions_after_password_reset()
returns void language plpgsql security definer set search_path = ''
as $$
declare current_user_id uuid := auth.uid();
begin
  if current_user_id is null then raise exception 'authentication required'; end if;
  if not exists(select 1 from auth.users where id=current_user_id and email_confirmed_at is not null) then
    raise exception 'verified account required';
  end if;
  update public.user_sessions set revoked_at=now()
    where user_id=current_user_id and revoked_at is null;
  update public.trusted_devices set revoked_at=now()
    where user_id=current_user_id and revoked_at is null;
  insert into public.account_recovery_events(user_id,event_type) values(current_user_id,'revoked');
  insert into public.security_audit_events(actor_user_id,event_type,target_type,target_id)
    values(current_user_id,'auth.password_reset.sessions_revoked','profile',current_user_id::text);
end;
$$;

create or replace function public.record_password_reset_completed()
returns void language plpgsql security definer set search_path = ''
as $$
declare current_user_id uuid := auth.uid();
begin
  if current_user_id is null then raise exception 'authentication required'; end if;
  if not exists(select 1 from public.account_recovery_events
    where user_id=current_user_id and event_type='revoked' and created_at>now()-interval '15 minutes') then
    raise exception 'password reset revocation was not recorded';
  end if;
  insert into public.account_recovery_events(user_id,event_type) values(current_user_id,'completed');
  insert into public.security_audit_events(actor_user_id,event_type,target_type,target_id)
    values(current_user_id,'auth.password_reset.completed','profile',current_user_id::text);
end;
$$;

revoke all on function public.begin_device_login_challenge(text) from public,anon;
revoke all on function public.register_trusted_device_session(text) from public,anon;
revoke all on function public.verify_device_login_challenge(uuid,text,text) from public,anon;
revoke all on function public.revoke_trusted_device(uuid) from public,anon;
revoke all on function public.revoke_current_auth_session() from public,anon;
revoke all on function public.revoke_sessions_after_password_reset() from public,anon;
revoke all on function public.record_password_reset_completed() from public,anon;
grant execute on function public.begin_device_login_challenge(text) to authenticated;
grant execute on function public.register_trusted_device_session(text) to authenticated;
grant execute on function public.verify_device_login_challenge(uuid,text,text) to authenticated;
grant execute on function public.revoke_trusted_device(uuid) to authenticated;
grant execute on function public.revoke_current_auth_session() to authenticated;
grant execute on function public.revoke_sessions_after_password_reset() to authenticated;
grant execute on function public.record_password_reset_completed() to authenticated;
