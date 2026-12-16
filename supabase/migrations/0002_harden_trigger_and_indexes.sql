-- Revoke public/anon/authenticated RPC execution on auth trigger function
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Add covering indexes for remaining foreign keys
create index if not exists idx_clubs_owner_id on public.clubs (owner_id);
create index if not exists idx_club_settlements_from_user on public.club_settlements (from_user_id);
create index if not exists idx_club_settlements_to_user on public.club_settlements (to_user_id);
create index if not exists idx_club_settlements_recorded_by on public.club_settlements (recorded_by);
create index if not exists idx_hand_histories_club_id on public.hand_histories (club_id);
