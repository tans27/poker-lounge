-- List the 13 provisioned members with their canonical profile IDs and display names

create or replace function public.list_provisioned_members(target_usernames text[])
returns table (
  id uuid,
  username text,
  display_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.username, p.display_name
  from public.profiles p
  where lower(p.username) = any(
    select lower(u) from unnest(target_usernames) as u
  )
  order by lower(p.username) asc;
$$;

revoke all on function public.list_provisioned_members(text[]) from public;
grant execute on function public.list_provisioned_members(text[]) to anon, authenticated;
