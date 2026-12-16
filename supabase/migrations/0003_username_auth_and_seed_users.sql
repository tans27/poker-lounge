-- Add username column for username-based sign-in and seed provisioned users

alter table public.profiles
  add column if not exists username text;

create unique index if not exists idx_profiles_username_lower
  on public.profiles (lower(username))
  where username is not null;

-- Backfill username for existing registered users from email prefix
update public.profiles p
set username = split_part(u.email, '@', 1)
from auth.users u
where p.id = u.id
  and p.username is null
  and u.email is not null
  and not exists (
    select 1
    from public.profiles p2
    where p2.id <> p.id
      and lower(p2.username) = lower(split_part(u.email, '@', 1))
  );

-- Keep handle_new_user in sync with username metadata / email prefix
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  default_name text;
  default_username text;
begin
  default_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(coalesce(new.email, 'Player'), '@', 1)
  );
  default_username := nullif(
    trim(coalesce(new.raw_user_meta_data ->> 'username', split_part(coalesce(new.email, ''), '@', 1))),
    ''
  );
  insert into public.profiles (id, display_name, avatar_url, username)
  values (
    new.id,
    left(default_name, 32),
    new.raw_user_meta_data ->> 'avatar_url',
    default_username
  )
  on conflict (id) do update
    set username = coalesce(public.profiles.username, excluded.username);
  return new;
end;
$$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Seed provisioned usernames idempotently
do $$
declare
  usernames text[] := array[
    'ltanh2',
    'ndnghia',
    'nndai',
    'dtduc',
    'cvanh',
    'nvlinh1',
    'nmthang',
    'ltquan',
    'ntanh1',
    'dvhieu2',
    'thdang1',
    'hhtoan'
  ];
  u text;
  new_uid uuid;
begin
  foreach u in array usernames loop
    if not exists (
      select 1 from public.profiles where lower(username) = lower(u)
    ) then
      new_uid := gen_random_uuid();
      insert into auth.users (
        instance_id,
        id,
        aud,
        role,
        email,
        encrypted_password,
        email_confirmed_at,
        raw_app_meta_data,
        raw_user_meta_data,
        created_at,
        updated_at
      )
      values (
        '00000000-0000-0000-0000-000000000000',
        new_uid,
        'authenticated',
        'authenticated',
        u || '@poker.local',
        '',
        now(),
        '{"provider":"username","providers":["username"]}'::jsonb,
        jsonb_build_object('display_name', u, 'username', u),
        now(),
        now()
      );

      insert into public.profiles (id, display_name, username)
      values (new_uid, u, u)
      on conflict (id) do update
        set username = excluded.username,
            display_name = coalesce(nullif(public.profiles.display_name, ''), excluded.display_name);
    end if;
  end loop;
end $$;

-- Exact single-username lookup RPC callable via Supabase publishable key
create or replace function public.resolve_username_login(target_username text)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name, p.avatar_url
  from public.profiles p
  where lower(p.username) = lower(trim(target_username))
  limit 1;
$$;

revoke all on function public.resolve_username_login(text) from public;
grant execute on function public.resolve_username_login(text) to anon, authenticated;
