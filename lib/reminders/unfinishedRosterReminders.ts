import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import { leagueOnboardingPath } from "@/lib/leagueOnboarding";
import { isPublicSalaryCapLeague } from "@/lib/publicLeagueSchedule";
import { BELT_HOLD_TIMEZONE, getCivilYmdInPst } from "@/lib/pstCivilTime";
import type { DueReminder } from "@/lib/reminders/reminderKeys";

const JOIN_DELAY_MS = 3 * 60 * 60 * 1000;
const MORNING_START_HOUR = 8;
const MORNING_END_HOUR = 12;

export type UnfinishedRosterReminder = DueReminder & {
  reminderKey: "roster_unfinished";
  leagueName: string;
  setupPath: string;
  showDay: boolean;
};

type LeagueJoin = {
  id: string;
  name: string | null;
  slug: string | null;
  start_date: string | null;
  registration_closes_at: string | null;
  visibility_type: string | null;
  league_type: string | null;
  season_slug: string | null;
  is_archived?: boolean | null;
};

type MemberRow = {
  user_id: string;
  league_id: string;
  joined_at: string | null;
  team_name: string | null;
  onboarding_completed_at: string | null;
  leagues: LeagueJoin | LeagueJoin[] | null;
};

function leagueOf(row: MemberRow): LeagueJoin | null {
  const league = row.leagues;
  if (!league) return null;
  return Array.isArray(league) ? league[0] ?? null : league;
}

function zonedHour(timeZone: string, now: Date): number {
  const hour = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    hourCycle: "h23",
  }).format(now);
  return Number(hour);
}

function safeTimeZone(raw: string | null | undefined): string {
  const tz = raw?.trim() || BELT_HOLD_TIMEZONE;
  try {
    zonedHour(tz, new Date());
    return tz;
  } catch {
    return BELT_HOLD_TIMEZONE;
  }
}

function showDateYmd(league: LeagueJoin): string | null {
  if (league.registration_closes_at) {
    const ms = Date.parse(league.registration_closes_at);
    if (Number.isFinite(ms)) return getCivilYmdInPst(ms);
  }
  const start = league.start_date?.slice(0, 10) ?? "";
  return /^\d{4}-\d{2}-\d{2}$/.test(start) ? start : null;
}

function setupPath(league: LeagueJoin, teamName: string | null): string {
  const slug = league.slug?.trim() || "";
  if (!teamName?.trim()) return leagueOnboardingPath(slug);
  return `/leagues/${encodeURIComponent(slug)}/salary-cap`;
}

/**
 * Public-league members whose roster is still unfinished.
 * First note is due 3 hours after join. A second note is due during local morning
 * on the Pacific date Raw closes registration, while setup can still be finished.
 */
export async function listUnfinishedRosterReminders(
  admin: SupabaseClient,
  now: Date = new Date()
): Promise<UnfinishedRosterReminder[]> {
  const { data, error } = await admin
    .from("league_members")
    .select(
      "user_id, league_id, joined_at, team_name, onboarding_completed_at, leagues!inner(id, name, slug, start_date, registration_closes_at, visibility_type, league_type, season_slug, is_archived)"
    )
    .is("onboarding_completed_at", null);
  if (error) throw new Error(error.message);

  const rows = (data ?? []) as MemberRow[];
  const userIds = [...new Set(rows.map((row) => row.user_id).filter(Boolean))];
  const timeZoneByUser = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profiles, error: profileErr } = await admin
      .from("profiles")
      .select("id, timezone")
      .in("id", userIds);
    if (profileErr) throw new Error(profileErr.message);
    for (const profile of profiles ?? []) {
      const row = profile as { id: string; timezone?: string | null };
      timeZoneByUser.set(row.id, safeTimeZone(row.timezone));
    }
  }

  const nowMs = now.getTime();
  const pacificToday = getCivilYmdInPst(nowMs);
  const due: UnfinishedRosterReminder[] = [];

  for (const row of rows) {
    const league = leagueOf(row);
    if (!league || !isPublicSalaryCapLeague(league)) continue;
    if (league.is_archived) continue;
    if (row.onboarding_completed_at?.trim()) continue;

    const closesAt = league.registration_closes_at ? Date.parse(league.registration_closes_at) : NaN;
    if (Number.isFinite(closesAt) && nowMs >= closesAt) continue;

    const joinedMs = row.joined_at ? Date.parse(row.joined_at) : NaN;
    if (!Number.isFinite(joinedMs) || nowMs - joinedMs < JOIN_DELAY_MS) continue;

    const leagueName = league.name?.trim() || "your league";
    const path = setupPath(league, row.team_name);
    const timeZone = timeZoneByUser.get(row.user_id) ?? BELT_HOLD_TIMEZONE;
    const hour = zonedHour(timeZone, now);
    const showYmd = showDateYmd(league);
    const showMorning =
      showYmd === pacificToday && hour >= MORNING_START_HOUR && hour < MORNING_END_HOUR;

    if (showMorning && showYmd) {
      due.push({
        userId: row.user_id,
        leagueId: row.league_id,
        reminderKey: "roster_unfinished",
        periodKey: `show:${showYmd}`,
        leagueName,
        setupPath: path,
        showDay: true,
      });
      continue;
    }

    due.push({
      userId: row.user_id,
      leagueId: row.league_id,
      reminderKey: "roster_unfinished",
      periodKey: "after_join",
      leagueName,
      setupPath: path,
      showDay: false,
    });
  }

  return due;
}
