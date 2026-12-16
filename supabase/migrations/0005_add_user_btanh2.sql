-- Seed provisioned user btanh2 with default password '123456'

do $$
declare
  new_uid uuid;
begin
  if not exists (
    select 1 from public.profiles where lower(username) = 'btanh2'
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
      'btanh2@poker.local',
      extensions.crypt('123456', extensions.gen_salt('bf')),
      now(),
      '{"provider":"username","providers":["username"]}'::jsonb,
      '{"display_name":"btanh2","username":"btanh2"}'::jsonb,
      now(),
      now()
    );

    insert into public.profiles (id, display_name, username)
    values (new_uid, 'btanh2', 'btanh2')
    on conflict (id) do update
      set username = excluded.username,
          display_name = coalesce(nullif(public.profiles.display_name, ''), excluded.display_name);
  end if;
end $$;
