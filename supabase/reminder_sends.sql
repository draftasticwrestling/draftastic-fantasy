-- Send log for scheduled league reminder emails.
-- One row means this user already claimed or received this reminder for this league and period.
-- Run in the Supabase SQL editor. Safe to re-run.
-- Service role writes these. No public policies.

create table if not exists public.reminder_sends (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  league_id uuid null references public.leagues (id) on delete cascade,
  reminder_key text not null,
  period_key text not null,
  status text not null default 'pending',
  claimed_at timestamptz not null default now(),
  sent_at timestamptz null,
  constraint reminder_sends_status_check check (status in ('pending', 'sent')),
  constraint reminder_sends_reminder_key_check check (char_length(reminder_key) between 1 and 64),
  constraint reminder_sends_period_key_check check (char_length(period_key) between 1 and 128)
);

comment on table public.reminder_sends is
  'Claim-and-send log for scheduled reminder emails. Prevents the hourly job from sending the same reminder twice.';
comment on column public.reminder_sends.reminder_key is
  'Which reminder: roster_unfinished, first_show, monday_preview, week_result, lineup_lock.';
comment on column public.reminder_sends.period_key is
  'Which occurrence: a week start such as 2026-12-14, or an event id for a lock reminder.';
comment on column public.reminder_sends.league_id is
  'League the reminder is about. Null only when the reminder is not tied to a league.';
comment on column public.reminder_sends.status is
  'pending while a send is in progress. sent after the email succeeds. A failed send deletes the pending row so the next run can retry.';

-- Null league_id must still collide. A plain unique constraint treats nulls as distinct.
create unique index if not exists reminder_sends_once
  on public.reminder_sends (
    user_id,
    reminder_key,
    coalesce(league_id, '00000000-0000-0000-0000-000000000000'::uuid),
    period_key
  );

create index if not exists idx_reminder_sends_user_claimed
  on public.reminder_sends (user_id, claimed_at desc);

create index if not exists idx_reminder_sends_pending
  on public.reminder_sends (claimed_at)
  where status = 'pending';

alter table public.reminder_sends enable row level security;

revoke all on table public.reminder_sends from anon, authenticated;
grant select, insert, update, delete on table public.reminder_sends to service_role;
