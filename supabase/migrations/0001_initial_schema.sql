-- PokerLounge initial Postgres schema & RLS policies
-- Compatible with Supabase Postgres 15+

create schema if not exists private;
revoke all on schema private from public;

-- 1. Profiles
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "Authenticated users can view profiles"
  on public.profiles for select
  to authenticated
  using (true);

create policy "Users can insert own profile"
  on public.profiles for insert
  to authenticated
  with check ((select auth.uid()) = id);

create policy "Users can update own profile"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  default_name text;
begin
  default_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
    split_part(coalesce(new.email, 'Player'), '@', 1)
  );
  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(default_name, 32),
    new.raw_user_meta_data ->> 'avatar_url'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- 2. Clubs
create table if not exists public.clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  invite_code text not null unique,
  owner_id uuid not null references public.profiles(id) on delete cascade,
  default_sb int not null default 10 check (default_sb > 0),
  default_bb int not null default 20 check (default_bb > 0),
  default_ante int not null default 0 check (default_ante >= 0),
  default_ante_type text not null default 'none' check (default_ante_type in ('none', 'classic', 'bb_ante')),
  default_min_buyin int not null default 400 check (default_min_buyin > 0),
  default_max_buyin int not null default 2000 check (default_max_buyin >= default_min_buyin),
  default_max_seats int not null default 9 check (default_max_seats between 2 and 10),
  default_turn_timer int not null default 30 check (default_turn_timer between 10 and 120),
  default_time_bank int not null default 60 check (default_time_bank between 0 and 300),
  created_at timestamptz not null default now()
);

alter table public.clubs enable row level security;

-- 3. Club Members
create table if not exists public.club_members (
  club_id uuid not null references public.clubs(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (club_id, user_id)
);

create index if not exists idx_club_members_user_id on public.club_members (user_id);

alter table public.club_members enable row level security;

-- Security-definer helpers in non-exposed private schema (avoids RLS recursion)
create or replace function private.is_club_member(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.club_members cm
    where cm.club_id = target_club_id
      and cm.user_id = (select auth.uid())
  );
$$;

create or replace function private.is_club_admin(target_club_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.club_members cm
    where cm.club_id = target_club_id
      and cm.user_id = (select auth.uid())
      and cm.role in ('owner', 'admin')
  );
$$;

create policy "Club members can view their clubs"
  on public.clubs for select
  to authenticated
  using (
    owner_id = (select auth.uid())
    or private.is_club_member(id)
  );

create policy "Authenticated users can create clubs"
  on public.clubs for insert
  to authenticated
  with check ((select auth.uid()) = owner_id);

create policy "Club owner or admin can update club defaults"
  on public.clubs for update
  to authenticated
  using (
    owner_id = (select auth.uid())
    or private.is_club_admin(id)
  )
  with check (
    owner_id = (select auth.uid())
    or private.is_club_admin(id)
  );

create policy "Club members can view membership roster"
  on public.club_members for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_club_member(club_id)
  );

create policy "Users can join clubs as member"
  on public.club_members for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and (
      role = 'member'
      or exists (
        select 1 from public.clubs c
        where c.id = club_id and c.owner_id = (select auth.uid())
      )
    )
  );

create policy "Users can leave or admins can remove members"
  on public.club_members for delete
  to authenticated
  using (
    user_id = (select auth.uid())
    or private.is_club_admin(club_id)
  );

-- 4. Poker Tables
create table if not exists public.poker_tables (
  id text primary key,
  club_id uuid references public.clubs(id) on delete set null,
  host_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  status text not null default 'active' check (status in ('active', 'closed')),
  config jsonb not null,
  has_password boolean not null default false,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists idx_poker_tables_club_status on public.poker_tables (club_id, status);
create index if not exists idx_poker_tables_host_id on public.poker_tables (host_id);

alter table public.poker_tables enable row level security;

create policy "Authenticated users can view active or club tables"
  on public.poker_tables for select
  to authenticated
  using (
    status = 'active'
    or host_id = (select auth.uid())
    or (club_id is not null and private.is_club_member(club_id))
  );

create policy "Authenticated users can create tables"
  on public.poker_tables for insert
  to authenticated
  with check ((select auth.uid()) = host_id);

create policy "Host can update own table"
  on public.poker_tables for update
  to authenticated
  using ((select auth.uid()) = host_id)
  with check ((select auth.uid()) = host_id);

-- 5. Session Ledgers (written authoritatively by Worker service role)
create table if not exists public.session_ledgers (
  id uuid primary key default gen_random_uuid(),
  table_id text not null references public.poker_tables(id) on delete cascade,
  club_id uuid references public.clubs(id) on delete set null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  display_name text not null,
  total_buy_in int not null default 0,
  total_buy_out int not null default 0,
  final_stack int not null default 0,
  net_chips int generated always as (total_buy_out + final_stack - total_buy_in) stored,
  hands_played int not null default 0,
  vpip_hands int not null default 0,
  pfr_hands int not null default 0,
  session_month text not null,
  joined_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (table_id, user_id)
);

create index if not exists idx_session_ledgers_club_month on public.session_ledgers (club_id, session_month);
create index if not exists idx_session_ledgers_user_month on public.session_ledgers (user_id, session_month);

alter table public.session_ledgers enable row level security;

create policy "Users and club members can view session ledgers"
  on public.session_ledgers for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (club_id is not null and private.is_club_member(club_id))
  );

-- 6. Club Settlements (running tab payments)
create table if not exists public.club_settlements (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs(id) on delete cascade,
  from_user_id uuid not null references public.profiles(id) on delete cascade,
  to_user_id uuid not null references public.profiles(id) on delete cascade,
  amount_chips int not null check (amount_chips > 0),
  note text,
  settled_at timestamptz not null default now(),
  recorded_by uuid not null references public.profiles(id) on delete cascade
);

create index if not exists idx_club_settlements_club_date on public.club_settlements (club_id, settled_at desc);

alter table public.club_settlements enable row level security;

create policy "Club members can view club settlements"
  on public.club_settlements for select
  to authenticated
  using (private.is_club_member(club_id));

create policy "Club members can record club settlements"
  on public.club_settlements for insert
  to authenticated
  with check (
    private.is_club_member(club_id)
    and (select auth.uid()) = recorded_by
  );

-- 7. Hand Histories (written authoritatively by Worker service role)
create table if not exists public.hand_histories (
  id uuid primary key default gen_random_uuid(),
  table_id text not null references public.poker_tables(id) on delete cascade,
  club_id uuid references public.clubs(id) on delete set null,
  hand_number int not null,
  small_blind int not null,
  big_blind int not null,
  ante int not null default 0,
  ante_type text not null default 'none',
  pot_total int not null,
  board jsonb not null default '[]'::jsonb,
  winners jsonb not null default '[]'::jsonb,
  summary text not null,
  actions jsonb not null default '[]'::jsonb,
  played_at timestamptz not null default now(),
  unique (table_id, hand_number)
);

create index if not exists idx_hand_histories_table_hand on public.hand_histories (table_id, hand_number desc);

alter table public.hand_histories enable row level security;

create policy "Participants and club members can view hand histories"
  on public.hand_histories for select
  to authenticated
  using (
    (club_id is not null and private.is_club_member(club_id))
    or exists (
      select 1 from public.session_ledgers sl
      where sl.table_id = hand_histories.table_id
        and sl.user_id = (select auth.uid())
    )
  );

-- 8. Monthly Club Ledger View (invoker security)
create or replace view public.monthly_club_ledger_view
with (security_invoker = true) as
select
  sl.club_id,
  sl.session_month,
  sl.user_id,
  max(sl.display_name) as display_name,
  count(distinct sl.table_id)::int as tables_joined,
  sum(sl.total_buy_in)::int as total_buy_in,
  sum(sl.total_buy_out + sl.final_stack)::int as total_buy_out,
  sum(sl.net_chips)::int as net_chips,
  sum(sl.hands_played)::int as hands_played,
  sum(sl.vpip_hands)::int as vpip_hands,
  sum(sl.pfr_hands)::int as pfr_hands
from public.session_ledgers sl
where sl.club_id is not null
group by sl.club_id, sl.session_month, sl.user_id;
