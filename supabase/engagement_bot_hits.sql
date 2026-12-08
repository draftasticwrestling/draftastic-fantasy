-- Daily crawler counts for the engagement panel. One row per day and country, not one row per hit.
-- Service role writes these. No public policies.

create table if not exists public.engagement_bot_hits (
  day date not null,
  country text not null default '',
  hits integer not null default 0,
  primary key (day, country)
);

comment on table public.engagement_bot_hits is
  'Known crawler requests skipped from engagement_events, rolled up by UTC day and country code.';

alter table public.engagement_bot_hits enable row level security;

create or replace function public.engagement_bot_hit(p_day date, p_country text)
returns void
language sql
security definer
set search_path = public
as $$
  insert into public.engagement_bot_hits (day, country, hits)
  values (p_day, coalesce(p_country, ''), 1)
  on conflict (day, country) do update
    set hits = public.engagement_bot_hits.hits + 1;
$$;

revoke all on function public.engagement_bot_hit(date, text) from public;
grant execute on function public.engagement_bot_hit(date, text) to service_role;
