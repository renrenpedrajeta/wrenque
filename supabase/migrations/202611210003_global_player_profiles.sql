-- Phase 2 global Player profiles and private four-photo avatar storage.
-- This migration is additive and does not touch venue players or match history.

create table public.player_profiles (
  user_id uuid primary key references public.player_accounts(user_id) on delete cascade,
  display_name text,
  skill_level text,
  photo_display_consent_version text,
  photo_display_consent_at timestamptz,
  profile_completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint player_profiles_display_name_length check (
    display_name is null or (char_length(btrim(display_name)) between 1 and 80)
  ),
  constraint player_profiles_skill_level check (
    skill_level is null or skill_level in (
      'beginner', 'novice', 'high-novice', 'lower-intermediate', 'advanced-intermediate', 'advanced'
    )
  ),
  constraint player_profiles_consent_pair check (
    (photo_display_consent_version is null) = (photo_display_consent_at is null)
  )
);
alter table public.player_profiles enable row level security;
alter table public.player_profiles force row level security;
revoke all on public.player_profiles from public, anon, authenticated;
grant all on public.player_profiles to service_role;

create table public.player_profile_photos (
  user_id uuid not null references public.player_accounts(user_id) on delete cascade,
  slot smallint not null check (slot between 1 and 4),
  object_key text not null unique,
  content_type text not null default 'image/webp' check (content_type = 'image/webp'),
  byte_size integer not null check (byte_size between 1 and 2097152),
  width integer not null check (width between 1 and 1200),
  height integer not null check (height between 1 and 1500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, slot),
  constraint player_profile_photo_key_ownership check (
    object_key like user_id::text || '/' || slot::text || '/%'
  )
);
alter table public.player_profile_photos enable row level security;
alter table public.player_profile_photos force row level security;
revoke all on public.player_profile_photos from public, anon, authenticated;
grant all on public.player_profile_photos to service_role;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('player-avatars', 'player-avatars', false, 2097152, array['image/webp'])
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Players read own avatar files" on storage.objects;
create policy "Players read own avatar files"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'player-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "Players upload own avatar files" on storage.objects;
create policy "Players upload own avatar files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'player-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "Players update own avatar files" on storage.objects;
create policy "Players update own avatar files"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'player-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'player-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
drop policy if exists "Players delete own avatar files" on storage.objects;
create policy "Players delete own avatar files"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'player-avatars'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create or replace function public.save_player_profile(
  p_user_id uuid,
  p_display_name text,
  p_skill_level text,
  p_consent_version text,
  p_consent boolean
)
returns table (profile_completed boolean, photo_count integer)
language plpgsql security definer set search_path = ''
as $$
declare
  saved_consent_version text;
  saved_consent_at timestamptz;
  photo_total integer;
  complete_now boolean;
begin
  if not exists (
    select 1 from public.player_accounts a
    where a.user_id = p_user_id and a.account_status = 'active'
  ) then
    raise exception 'Active player account required.' using errcode = '42501';
  end if;
  if p_display_name is null or char_length(btrim(p_display_name)) not between 1 and 80 then
    raise exception 'Display name must contain 1 to 80 characters.' using errcode = '22023';
  end if;
  if p_skill_level is null or p_skill_level not in (
    'beginner', 'novice', 'high-novice', 'lower-intermediate', 'advanced-intermediate', 'advanced'
  ) then
    raise exception 'A valid Wrenque skill tier is required.' using errcode = '22023';
  end if;
  if p_consent and p_consent_version is distinct from 'player-photo-display-v1' then
    raise exception 'The current photo display disclosure must be acknowledged.' using errcode = '22023';
  end if;

  insert into public.player_profiles (user_id, display_name, skill_level)
  values (p_user_id, btrim(p_display_name), p_skill_level)
  on conflict (user_id) do update set
    display_name = excluded.display_name,
    skill_level = excluded.skill_level,
    updated_at = pg_catalog.now();

  if p_consent then
    update public.player_profiles p set
      photo_display_consent_version = p_consent_version,
      photo_display_consent_at = coalesce(p.photo_display_consent_at, pg_catalog.now()),
      updated_at = pg_catalog.now()
    where p.user_id = p_user_id;
  end if;

  select p.photo_display_consent_version, p.photo_display_consent_at
    into saved_consent_version, saved_consent_at
    from public.player_profiles p where p.user_id = p_user_id;
  select count(*)::integer into photo_total
    from public.player_profile_photos p where p.user_id = p_user_id;
  complete_now := photo_total = 4
    and saved_consent_version = 'player-photo-display-v1'
    and saved_consent_at is not null;
  update public.player_profiles p set
    profile_completed_at = case
      when complete_now then coalesce(p.profile_completed_at, pg_catalog.now())
      else null
    end,
    updated_at = pg_catalog.now()
  where p.user_id = p_user_id;
  return query select complete_now, photo_total;
end;
$$;

create or replace function public.replace_player_profile_photo(
  p_user_id uuid,
  p_slot smallint,
  p_object_key text,
  p_byte_size integer,
  p_width integer,
  p_height integer
)
returns text
language plpgsql security definer set search_path = ''
as $$
declare
  previous_key text;
  locked_user uuid;
begin
  select a.user_id into locked_user from public.player_accounts a
    where a.user_id = p_user_id and a.account_status = 'active'
    for update;
  if not found then
    raise exception 'Active player account required.' using errcode = '42501';
  end if;
  if p_slot not between 1 and 4
    or p_byte_size not between 1 and 2097152
    or p_width not between 1 and 1200
    or p_height not between 1 and 1500
    or p_object_key not like p_user_id::text || '/' || p_slot::text || '/%.webp' then
    raise exception 'Invalid player photo metadata.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'player-avatars' and o.name = p_object_key
  ) then
    raise exception 'Uploaded player photo not found in private storage.' using errcode = '22023';
  end if;

  select p.object_key into previous_key from public.player_profile_photos p
    where p.user_id = p_user_id and p.slot = p_slot for update;

  insert into public.player_profile_photos (user_id, slot, object_key, byte_size, width, height)
  values (p_user_id, p_slot, p_object_key, p_byte_size, p_width, p_height)
  on conflict (user_id, slot) do update set
    object_key = excluded.object_key,
    byte_size = excluded.byte_size,
    width = excluded.width,
    height = excluded.height,
    updated_at = pg_catalog.now();
  return previous_key;
end;
$$;

revoke all on function public.save_player_profile(uuid,text,text,text,boolean) from public, anon, authenticated;
revoke all on function public.replace_player_profile_photo(uuid,smallint,text,integer,integer,integer) from public, anon, authenticated;
grant execute on function public.save_player_profile(uuid,text,text,text,boolean) to service_role;
grant execute on function public.replace_player_profile_photo(uuid,smallint,text,integer,integer,integer) to service_role;

