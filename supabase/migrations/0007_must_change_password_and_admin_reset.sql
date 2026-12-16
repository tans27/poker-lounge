-- Add must_change_password tracking and admin password reset RPC

alter table public.profiles
  add column if not exists must_change_password boolean not null default false;

update public.profiles p
set must_change_password = true
from auth.users u
where u.id = p.id
  and u.encrypted_password is not null
  and u.encrypted_password <> ''
  and u.encrypted_password = extensions.crypt('123456', u.encrypted_password);

drop function if exists public.verify_username_password(text, text);

create or replace function public.verify_username_password(
  target_username text,
  target_password text
)
returns table (
  id uuid,
  username text,
  display_name text,
  avatar_url text,
  must_change_password boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name, p.avatar_url, coalesce(p.must_change_password, false) as must_change_password
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(p.username) = lower(trim(target_username))
    and u.encrypted_password is not null
    and u.encrypted_password <> ''
    and u.encrypted_password = extensions.crypt(target_password, u.encrypted_password)
  limit 1;
$$;

revoke all on function public.verify_username_password(text, text) from public;
grant execute on function public.verify_username_password(text, text) to anon, authenticated;

create or replace function public.change_username_password(
  target_user_id uuid,
  current_password text,
  new_password text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new_password is null or length(new_password) < 6 then
    return false;
  end if;

  update auth.users
  set encrypted_password = extensions.crypt(new_password, extensions.gen_salt('bf')),
      updated_at = now()
  where id = target_user_id
    and encrypted_password is not null
    and encrypted_password <> ''
    and encrypted_password = extensions.crypt(current_password, encrypted_password);

  if not found then
    return false;
  end if;

  update public.profiles
  set must_change_password = false
  where id = target_user_id;

  return true;
end;
$$;

revoke all on function public.change_username_password(uuid, text, text) from public;
grant execute on function public.change_username_password(uuid, text, text) to anon, authenticated;

create or replace function public.admin_reset_user_password(
  target_username text,
  new_password text default '123456'
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if target_username is null or new_password is null or length(new_password) < 6 then
    return false;
  end if;

  select p.id
  into v_user_id
  from public.profiles p
  where lower(p.username) = lower(trim(target_username))
  limit 1;

  if v_user_id is null then
    return false;
  end if;

  update auth.users
  set encrypted_password = extensions.crypt(new_password, extensions.gen_salt('bf')),
      updated_at = now()
  where id = v_user_id;

  if not found then
    return false;
  end if;

  update public.profiles
  set must_change_password = true
  where id = v_user_id;

  return true;
end;
$$;

revoke all on function public.admin_reset_user_password(text, text) from public, anon, authenticated;
grant execute on function public.admin_reset_user_password(text, text) to service_role;
