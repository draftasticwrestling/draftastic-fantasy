import type { SupabaseClient } from "@supabase/supabase-js";
import { salaryCapHeadToHeadBreaksTiesWithSeasonPoints } from "@/lib/beatTheFoundersLeague";
import { EVENT_STATUSES_FOR_SCORING } from "@/lib/eventsScoring";
import { getMondayOfWeek, getWeeksInRange } from "@/lib/fantasyWeekBounds";
import { eventCountsForLeagueMatchPoints } from "@/lib/leagueEventScoring";
import {
  computeMatchupWltByUserId,
  getLeagueWeeklyMatchups,
  getPointsByOwnerForLeagueWithBonuses,
  getScheduledMatchupsForWeek,
  getXpSeededMemberUserIds,
  type WeeklyMatchupResult,
} from "@/lib/leagueMatchups";
import { definedSeasonScoringStartYmd } from "@/lib/leagueSeasons";
import { leagueUsesHeadToHeadRecords } from "@/lib/leagueStructure";
import { getEffectiveLeagueStartDate, getLeagueStandingsMembers } from "@/lib/leagues";
import type { UserLoginNudge } from "@/lib/loginNudges";

type LeagueFields = {
  slug?: string | null;
  name?: string | null;
  draft_status?: string | null;
  is_archived?: boolean | null;
  league_type?: string | null;
  season_slug?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  draft_date?: string | null;
  max_teams?: number | null;
};

export type ScoringCorrectionMembership = {
  league_id: string;
  leagues?: LeagueFields | null;
};

const NOTICE_TTL_MS = 10 * 60 * 1000;
const noticeCache = new Map<string, { expires: number; nudges: UserLoginNudge[] }>();

function ymd(value: string | null | undefined): string | null {
  const sliced = value ? value.slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(sliced) ? sliced : null;
}

/** Scoring start before this correction: draft date when set, otherwise the stored start. */
export function legacyLeagueScoringStartYmd(league: {
  start_date?: string | null;
  draft_date?: string | null;
}): string | null {
  const draft = ymd(league.draft_date);
  const start = ymd(league.start_date);
  if (!draft && !start) return null;
  return draft || start;
}

function formatLongDate(ymdValue: string): string {
  const [year, month, day] = ymdValue.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatPoints(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return rounded.toFixed(2).replace(/\.?0+$/, "");
}

function formatRecord(record: { w: number; l: number; t: number }): string {
  return record.t > 0 ? `${record.w}-${record.l}-${record.t}` : `${record.w}-${record.l}`;
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function showLabel(name: string, date: string | null | undefined): string {
  const ymdValue = (date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymdValue)) return name;
  const [year, month, day] = ymdValue.split("-").map(Number);
  const short = new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return `${name} on ${short}`;
}

function pointsSentence(before: number, after: number): string {
  if (before > after + 0.001) {
    return `That removes ${formatPoints(before - after)} points from your team. Your season total is ${formatPoints(after)}. It had been ${formatPoints(before)}.`;
  }
  if (after > before + 0.001) {
    return `Your season total is ${formatPoints(after)}. It had been ${formatPoints(before)}.`;
  }
  return `Your season point total is unchanged at ${formatPoints(after)}.`;
}

function recordForStart(
  leagueType: string | null,
  leagueSlug: string | null,
  memberUserIds: string[],
  seededMemberUserIds: string[],
  weeklyResults: WeeklyMatchupResult[],
  start: string,
  end: string,
  maxTeams: number | null,
  draftStatus: string | null
): Record<string, { w: number; l: number; t: number }> {
  const weekStarts = end ? getWeeksInRange(start, end) : [];
  const breakTies = salaryCapHeadToHeadBreaksTiesWithSeasonPoints(leagueType, leagueSlug);
  return computeMatchupWltByUserId(leagueType, memberUserIds, weeklyResults, {
    breakTiedWeeksWithSeasonPoints: breakTies,
    matchupResolver: (week) =>
      getScheduledMatchupsForWeek({
        weekStart: week.weekStart,
        weekStarts,
        memberUserIds,
        seededMemberUserIds,
        maxTeams,
        draftStatus,
        weeklyResults,
        breakTiedWeeksWithSeasonPoints: breakTies,
        leagueSlug,
      }),
  });
}

async function removedShowNames(
  supabase: SupabaseClient,
  legacyStart: string,
  correctedStart: string,
  seasonSlug: string | null
): Promise<string[]> {
  const { data } = await supabase
    .from("events")
    .select("id, name, date")
    .in("status", [...EVENT_STATUSES_FOR_SCORING])
    .gte("date", legacyStart)
    .lt("date", correctedStart)
    .order("date", { ascending: true });
  const names: string[] = [];
  for (const row of (data ?? []) as Array<{ id?: string | null; name?: string | null; date?: string | null }>) {
    if (!eventCountsForLeagueMatchPoints(row, seasonSlug)) continue;
    const name = row.name?.trim();
    if (!name) continue;
    const label = showLabel(name, row.date);
    if (!names.includes(label)) names.push(label);
  }
  return names;
}

async function noticeForLeague(
  supabase: SupabaseClient,
  userId: string,
  leagueId: string,
  league: LeagueFields,
  legacyStart: string,
  correctedStart: string
): Promise<UserLoginNudge | null> {
  const slug = league.slug?.trim() ?? "";
  if (!slug) return null;
  const leagueName = league.name?.trim() || slug;
  const seasonSlug = league.season_slug ?? null;
  const end = ymd(league.end_date) ?? "";
  const isHeadToHead = leagueUsesHeadToHeadRecords(league.league_type);
  const year = Number((ymd(league.start_date) || end || legacyStart).slice(0, 4));
  const floor =
    seasonSlug && Number.isFinite(year) ? definedSeasonScoringStartYmd(seasonSlug, year) : null;
  const startLabel = floor && correctedStart === floor ? "This season's first show" : "This league's scoring start";

  const showNames = await removedShowNames(supabase, legacyStart, correctedStart, seasonSlug);
  const legacyMonday = getMondayOfWeek(legacyStart);
  const correctedMonday = getMondayOfWeek(correctedStart);
  if (showNames.length === 0 && legacyMonday === correctedMonday) return null;

  const members = await getLeagueStandingsMembers(leagueId, {
    league_type: league.league_type ?? null,
    season_slug: seasonSlug,
  });
  const memberUserIds = members.map((member) => member.user_id);
  const [pointsNow, pointsThen, weeksNow, weeksThen, seededMemberUserIds] = await Promise.all([
    getPointsByOwnerForLeagueWithBonuses(leagueId, supabase),
    getPointsByOwnerForLeagueWithBonuses(leagueId, supabase, { scoringStartYmd: legacyStart }),
    isHeadToHead ? getLeagueWeeklyMatchups(leagueId, supabase) : Promise.resolve([]),
    isHeadToHead
      ? getLeagueWeeklyMatchups(leagueId, supabase, { scoringStartYmd: legacyStart })
      : Promise.resolve([]),
    isHeadToHead ? getXpSeededMemberUserIds(memberUserIds, supabase) : Promise.resolve([]),
  ]);

  const beforePoints = pointsThen[userId] ?? 0;
  const afterPoints = pointsNow[userId] ?? 0;
  const paragraphs = [
    `${leagueName} started counting points on ${formatLongDate(legacyStart)}, at the next event after the draft. ${startLabel} is ${formatLongDate(correctedStart)}, so shows before that date no longer count.`,
  ];
  if (showNames.length > 0) {
    const listed = showNames.length > 8 ? [...showNames.slice(0, 7), `${showNames.length - 7} more shows`] : showNames;
    paragraphs.push(`The shows taken off the scoreboard are ${joinNames(listed)}.`);
  }
  paragraphs.push(pointsSentence(beforePoints, afterPoints));

  if (isHeadToHead) {
    const beforeRecord = recordForStart(
      league.league_type ?? null,
      slug,
      memberUserIds,
      seededMemberUserIds,
      weeksThen,
      legacyStart,
      end,
      league.max_teams ?? null,
      league.draft_status ?? null
    )[userId] ?? { w: 0, l: 0, t: 0 };
    const afterRecord = recordForStart(
      league.league_type ?? null,
      slug,
      memberUserIds,
      seededMemberUserIds,
      weeksNow,
      correctedStart,
      end,
      league.max_teams ?? null,
      league.draft_status ?? null
    )[userId] ?? { w: 0, l: 0, t: 0 };
    const recordChanged =
      beforeRecord.w !== afterRecord.w || beforeRecord.l !== afterRecord.l || beforeRecord.t !== afterRecord.t;
    if (recordChanged) {
      paragraphs.push(
        `Your win-loss record was ${formatRecord(beforeRecord)} and is now ${formatRecord(afterRecord)}. Matchup week 1 is the week of ${formatLongDate(correctedMonday)}.`
      );
    } else if (legacyMonday !== correctedMonday) {
      paragraphs.push(
        `Your win-loss record is still ${formatRecord(afterRecord)}. Matchup week 1 is the week of ${formatLongDate(correctedMonday)}, so this week's pairing follows that schedule.`
      );
    } else {
      paragraphs.push(`Your win-loss record is still ${formatRecord(afterRecord)}.`);
    }
  }

  return {
    key: `scoring_start_correction:${leagueId}`,
    title: `${leagueName}: scoring start corrected`,
    body: paragraphs.join(" "),
    paragraphs,
    kicker: "Scoring correction",
    primaryCta: { label: "View league", href: `/leagues/${encodeURIComponent(slug)}` },
    secondaryCta: null,
    persist: "once",
  };
}

/**
 * One popup per in-progress league whose scoring start moved later because a draft
 * had opened the window before the season's defined start. Each member sees their
 * own point total and, in a head-to-head league, their win-loss record.
 */
export async function scoringStartCorrectionNudges(
  supabase: SupabaseClient,
  userId: string,
  memberships: ScoringCorrectionMembership[]
): Promise<UserLoginNudge[]> {
  const today = new Date().toISOString().slice(0, 10);
  const impacted: Array<{
    leagueId: string;
    league: LeagueFields;
    legacyStart: string;
    correctedStart: string;
  }> = [];

  for (const row of memberships) {
    const league = row.leagues;
    if (!league || league.is_archived) continue;
    if (String(league.draft_status ?? "") !== "completed") continue;
    const end = ymd(league.end_date);
    if (end && end < today) continue;
    const legacyStart = legacyLeagueScoringStartYmd(league);
    if (!legacyStart) continue;
    const correctedStart = getEffectiveLeagueStartDate({
      start_date: league.start_date ?? null,
      draft_date: league.draft_date ?? null,
      end_date: league.end_date ?? null,
      season_slug: league.season_slug ?? null,
      slug: league.slug ?? null,
    });
    if (correctedStart <= legacyStart) continue;
    impacted.push({ leagueId: row.league_id, league, legacyStart, correctedStart });
  }

  if (impacted.length === 0) return [];

  const cacheKey = `${userId}|${impacted
    .map((row) => `${row.leagueId}:${row.legacyStart}:${row.correctedStart}`)
    .sort()
    .join(",")}`;
  const cached = noticeCache.get(cacheKey);
  if (cached && cached.expires > Date.now()) return cached.nudges;

  const nudges: UserLoginNudge[] = [];
  let failed = false;
  for (const row of impacted) {
    try {
      const nudge = await noticeForLeague(
        supabase,
        userId,
        row.leagueId,
        row.league,
        row.legacyStart,
        row.correctedStart
      );
      if (nudge) nudges.push(nudge);
    } catch {
      failed = true;
    }
  }
  nudges.sort((a, b) => a.title.localeCompare(b.title));
  if (!failed) noticeCache.set(cacheKey, { expires: Date.now() + NOTICE_TTL_MS, nudges });
  return nudges;
}
