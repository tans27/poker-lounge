-- Set default password ('123456') for users without a password and add password verification / change RPCs

update auth.users
set encrypted_password = extensions.crypt('123456', extensions.gen_salt('bf')),
    updated_at = now()
where encrypted_password is null or encrypted_password = '';

drop function if exists public.resolve_username_login(text);

create or replace function public.verify_username_password(
  target_username text,
  target_password text
)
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

  return found;
end;
$$;

revoke all on function public.change_username_password(uuid, text, text) from public;
grant execute on function public.change_username_password(uuid, text, text) to anon, authenticated;
