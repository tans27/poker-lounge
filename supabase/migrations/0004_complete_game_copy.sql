-- Lets Supabase hold a complete copy of each game: what a hand replay needs,
-- and who hosted a table and when it was last used.
alter table public.hand_histories
  add column if not exists players jsonb,
  add column if not exists dealer_seat int,
  add column if not exists max_seats int;

alter table public.poker_tables
  add column if not exists host_name text,
  add column if not exists last_activity_at timestamptz;
