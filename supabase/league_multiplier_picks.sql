-- Multiplier Test RTWM h2h: weekly multiplier and block picks.
-- Run in the Supabase SQL editor.

create table if not exists public.league_multiplier_picks (
  league_id uuid not null references public.leagues (id) on delete cascade,
  week_start date not null,
  user_id uuid not null references auth.users (id) on delete cascade,
  multiplier_wrestler_id text,
  block_wrestler_id text,
  block_target_user_id uuid,
  locked_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (league_id, week_start, user_id)
);

comment on table public.league_multiplier_picks is
  'Weekly multiplier and block picks for the multiplier test league. Hidden from opponents until lock.';

alter table public.league_multiplier_picks enable row level security;

drop policy if exists "League members read own or locked multiplier picks" on public.league_multiplier_picks;
create policy "League members read own or locked multiplier picks"
  on public.league_multiplier_picks for select
  to authenticated
  using (
    public.current_user_is_league_member(league_id)
    and (auth.uid() = user_id or locked_at is not null)
  );

drop policy if exists "League members upsert own multiplier picks" on public.league_multiplier_picks;
create policy "League members upsert own multiplier picks"
  on public.league_multiplier_picks for insert
  to authenticated
  with check (
    auth.uid() = user_id
    and public.current_user_is_league_member(league_id)
    and locked_at is null
  );

drop policy if exists "League members update own multiplier picks" on public.league_multiplier_picks;
create policy "League members update own multiplier picks"
  on public.league_multiplier_picks for update
  to authenticated
  using (auth.uid() = user_id and public.current_user_is_league_member(league_id) and locked_at is null)
  with check (
    auth.uid() = user_id
    and public.current_user_is_league_member(league_id)
    and locked_at is null
  );
