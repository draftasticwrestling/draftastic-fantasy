-- Roster-setup reminder emails. Default on. Safe to re-run.

alter table public.profiles
  add column if not exists notify_roster_setup boolean not null default true;

comment on column public.profiles.notify_roster_setup is
  'Email when a public-league roster is still unfinished a few hours after joining, and again on the morning of the first scored show.';
