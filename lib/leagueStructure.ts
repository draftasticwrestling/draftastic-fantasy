/**
 * MVL league structure: roster size and gender minimums depend on number of teams
 * and (for small leagues) whether the season is Road to SummerSlam beta.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export const MIN_LEAGUE_TEAMS = 3;
/** Upper bound for legacy leagues already in the database (larger than beta max). */
export const MAX_LEAGUE_TEAMS = 12;

/** Minimum factions required to start a draft for this league type. */
export function getMinimumTeamsForLeagueType(leagueType: string | null | undefined): number {
  const t = String(leagueType ?? "").trim().toLowerCase();
  if (t === "head_to_head" || t === "combo" || t === "salary_cap_h2h") return 4;
  return MIN_LEAGUE_TEAMS;
}

/** Road to SummerSlam beta: new leagues may only use 3–6 teams. */
export const MAX_LEAGUE_TEAMS_BETA = 6;

/** Season slug from `lib/leagueSeasons` — only this season uses RTS beta roster caps for 3–6 teams. */
export const ROAD_TO_SUMMERSLAM_SEASON_SLUG = "road-to-summerslam";

/**
 * League UI header for Road to SummerSlam (desktop season rail, mobile pathway page).
 * Single source of truth so asset swaps apply everywhere.
 */
export const ROAD_TO_SUMMERSLAM_BANNER_SRC = "/images/season-belts/road-to-summer-belt-26.png";

/**
 * League UI header for Road to War Games (desktop season rail, mobile pathway page).
 * Single source of truth so asset swaps apply everywhere.
 */
export const ROAD_TO_WAR_GAMES_BANNER_SRC = "/images/season-belts/war-games-belt.png";

/**
 * League UI header for Road to WrestleMania (desktop season rail, mobile league home).
 * Single source of truth so asset swaps apply everywhere.
 */
export const ROAD_TO_WRESTLEMANIA_BANNER_SRC = "/images/season-belts/mania-belt-27.png";

/** Short test seasons that did not run a full Road to WrestleMania. */
export const TEST_LEAGUE_BELT_1_SRC = "/images/season-belts/test-league-belt-1.png";
export const TEST_LEAGUE_BELT_2_SRC = "/images/season-belts/test-league-belt-2.png";

/** Championships from the original Legacy League, before this site. */
export const ORIGINAL_LEGACY_LEAGUE_NAME = 'Original "Legacy League"';
export const ORIGINAL_LEGACY_LEAGUE_SEASON_SLUG = "legacy-league";
export const LEGACY_LEAGUE_2025_BELT_SRC = "/images/season-belts/legacy-league-2025-belt.png?v=2";
export const LEGACY_LEAGUE_2026_BELT_SRC = "/images/season-belts/legacy-league-2026-belt.png?v=2";

const TEST_LEAGUE_BELTS: Record<string, LeagueSeasonBelt> = {
  "season-points-test": { src: TEST_LEAGUE_BELT_1_SRC, alt: "Total Season Points Test" },
  "draftastic-test-2": { src: TEST_LEAGUE_BELT_2_SRC, alt: "Draftastic Test 2" },
};

/** Salary-cap league season championship (public leagues and admin salary-cap leagues). */
export const PUBLIC_LEAGUE_CHAMPIONSHIP_BANNER_SRC =
  "/images/season-belts/public-league-championship-26.png";

/** Heading on the salary-cap league season timeline (status bar). */
export const SALARY_CAP_CHAMPIONSHIP_PATHWAY_TITLE = "Championship Pathway";

/** Road to War Games (admin beta / NXT + H2H testing). */
export const ROAD_TO_WAR_GAMES_SEASON_SLUG = "road-to-war-games";

/** Pre-rename slug; accepted until DB rows are migrated. */
export const LEGACY_ROAD_TO_SURVIVOR_SERIES_SEASON_SLUG = "road-to-survivor-series";

/** @deprecated Use {@link ROAD_TO_WAR_GAMES_SEASON_SLUG} */
export const ROAD_TO_SURVIVOR_SERIES_SEASON_SLUG = ROAD_TO_WAR_GAMES_SEASON_SLUG;

export function isRoadToWarGamesSeasonSlug(seasonSlug: string | null | undefined): boolean {
  const s = (seasonSlug ?? "").trim();
  return s === ROAD_TO_WAR_GAMES_SEASON_SLUG || s === LEGACY_ROAD_TO_SURVIVOR_SERIES_SEASON_SLUG;
}

/** Road to WrestleMania private leagues (2026–27 window and later seasons on this slug). */
export const ROAD_TO_WRESTLEMANIA_SEASON_SLUG = "road-to-wrestlemania";

export function isRoadToWrestleManiaSeasonSlug(seasonSlug: string | null | undefined): boolean {
  return (seasonSlug ?? "").trim() === ROAD_TO_WRESTLEMANIA_SEASON_SLUG;
}

/**
 * WWE Main Event match points count in public leagues and Road to WrestleMania.
 * They do not count in Road to War Games (including the legacy Survivor Series slug).
 * A later War Games season that should include Main Event needs its own slug or an update here.
 */
export function leagueScoresWweMainEvent(seasonSlug: string | null | undefined): boolean {
  return !isRoadToWarGamesSeasonSlug(seasonSlug);
}

/** Admin testing: Total Season Points scoring with budget roster build (non-exclusive wrestlers). */
export const SALARY_CAP_LEAGUE_TYPE = "salary_cap";

/**
 * Public leagues formed after this type shipped: salary-cap rosters, ranked by head-to-head record.
 * Existing `salary_cap` public leagues stay Total Season Points.
 */
export const SALARY_CAP_H2H_LEAGUE_TYPE = "salary_cap_h2h";

/** New public salary-cap head-to-head leagues lock between these faction counts. */
export const PUBLIC_SALARY_CAP_H2H_MIN_TEAMS = 4;
export const PUBLIC_SALARY_CAP_H2H_MAX_TEAMS = 8;

export const SALARY_CAP_BUDGET_DEFAULT = 100;

export const SALARY_CAP_COST_TIERS = [5, 10, 15, 20, 25] as const;

/** Max wrestlers at $5 each with the standard $100 salary-cap budget. */
export const SALARY_CAP_MAX_ROSTER_SIZE = 20;

/** Beat the Founders budget is $150, so a faction can roster thirty $5 wrestlers. */
export const BEAT_THE_FOUNDERS_MAX_ROSTER_SIZE = 30;

const BEAT_THE_FOUNDERS_ROSTER_SLUGS = new Set(["beat-the-founders-league", "the-founders-league"]);

/** Roster cap for a salary-cap league. Beat the Founders is 30; every other salary-cap league stays at 20. */
export function salaryCapMaxRosterSize(leagueSlug?: string | null): number {
  if (BEAT_THE_FOUNDERS_ROSTER_SLUGS.has(String(leagueSlug ?? "").trim())) {
    return BEAT_THE_FOUNDERS_MAX_ROSTER_SIZE;
  }
  return SALARY_CAP_MAX_ROSTER_SIZE;
}

export function leagueUsesSalaryCap(leagueType: string | null | undefined): boolean {
  const t = String(leagueType ?? "").trim();
  return t === SALARY_CAP_LEAGUE_TYPE || t === SALARY_CAP_H2H_LEAGUE_TYPE;
}

/** Salary-cap roster build whose standings and playoffs follow head-to-head. */
export function leagueIsSalaryCapHeadToHead(leagueType: string | null | undefined): boolean {
  return String(leagueType ?? "").trim() === SALARY_CAP_H2H_LEAGUE_TYPE;
}

/** Standings rank by win-loss record (private head-to-head, or new public salary-cap head-to-head). */
export function leagueUsesHeadToHeadRecords(leagueType: string | null | undefined): boolean {
  const t = String(leagueType ?? "").trim();
  return t === "head_to_head" || t === SALARY_CAP_H2H_LEAGUE_TYPE;
}

/** Slug for rolling public salary-cap seasons (also used by some admin test leagues). */
export const PUBLIC_SALARY_CAP_SEASON_SLUG = "public-salary-cap";

export type LeagueSeasonBelt = { src: string; alt: string };

type LeagueSeasonBeltInput = {
  slug?: string | null;
  league_type?: string | null;
  draft_type?: string | null;
  season_slug?: string | null;
};

/**
 * Salary-cap roster/scoring format: explicit type, salary-cap draft flow, or public season slug.
 * Admin test leagues may only set `draft_type = salary_cap` without `league_type = salary_cap`.
 */
export function leagueIsSalaryCapFormat(league: LeagueSeasonBeltInput | null | undefined): boolean {
  if (!league) return false;
  if (leagueUsesSalaryCap(league.league_type)) return true;
  if (String(league.draft_type ?? "").trim() === "salary_cap") return true;
  if (String(league.season_slug ?? "").trim() === PUBLIC_SALARY_CAP_SEASON_SLUG) return true;
  return false;
}

/** Season championship belt for the league home rail and mobile pathway header. */
export function getLeagueSeasonBelt(league: LeagueSeasonBeltInput | null | undefined): LeagueSeasonBelt | null {
  const testBelt = TEST_LEAGUE_BELTS[(league?.slug ?? "").trim()];
  if (testBelt) return testBelt;
  // Every Road to WrestleMania league, including salary-cap seasons on this slug.
  if (isRoadToWrestleManiaSeasonSlug(league?.season_slug)) {
    return { src: ROAD_TO_WRESTLEMANIA_BANNER_SRC, alt: "Road to WrestleMania" };
  }
  // Chamber to Mania is the private beta that ran through WrestleMania. It shares the Mania belt.
  if ((league?.season_slug ?? "").trim() === "chamber-to-mania") {
    return { src: ROAD_TO_WRESTLEMANIA_BANNER_SRC, alt: "Chamber to Mania" };
  }
  if (leagueIsSalaryCapFormat(league)) {
    return { src: PUBLIC_LEAGUE_CHAMPIONSHIP_BANNER_SRC, alt: "Public League Championship" };
  }
  if (isRoadToWarGamesSeasonSlug(league?.season_slug)) {
    return { src: ROAD_TO_WAR_GAMES_BANNER_SRC, alt: "Road to War Games" };
  }
  if (league?.season_slug === ROAD_TO_SUMMERSLAM_SEASON_SLUG) {
    return { src: ROAD_TO_SUMMERSLAM_BANNER_SRC, alt: "Road to SummerSlam" };
  }
  return null;
}

/** Weekly PST title-hold belt (Mon–Sun week; credits once all PWBS events in that week are completed). */
export function leagueUsesWeeklyPstBeltHold(
  seasonSlug: string | null | undefined,
  leagueType?: string | null
): boolean {
  // Salary cap keeps weekly title holds even when the season is Road to WrestleMania.
  if (leagueUsesSalaryCap(leagueType)) return true;
  const s = (seasonSlug ?? "").trim();
  return (
    s === ROAD_TO_SUMMERSLAM_SEASON_SLUG ||
    isRoadToWarGamesSeasonSlug(s) ||
    isRoadToWrestleManiaSeasonSlug(s) ||
    // Public salary-cap leagues use the same weekly hold rules as How it Works /points (not calendar month-ends).
    s === PUBLIC_SALARY_CAP_SEASON_SLUG
  );
}

/** Whether this league includes NXT in the player pool and scoring.
 * Salary cap always includes NXT. Other leagues use the stored `include_nxt` flag
 * (always true for new leagues; legacy leagues may still be false — do not flip live leagues).
 */
export function leagueIncludesNxt(
  league: { include_nxt?: boolean | null; league_type?: string | null } | null | undefined
): boolean {
  if (!league) return false;
  if (leagueUsesSalaryCap(league.league_type)) return true;
  return Boolean(league.include_nxt);
}

export type RosterRules = {
  rosterSize: number;
  minFemale: number;
  minMale: number;
};

/**
 * Legacy roster rules by team count (7–12). Used for all non–Road-to-SummerSlam leagues,
 * and for RTS leagues with 7+ teams. For non-RTS leagues with 3–6 teams, we use the 7-team row.
 */
export const LEGACY_ROSTER_RULES_BY_TEAMS: Record<number, RosterRules> = {
  7: { rosterSize: 10, minFemale: 4, minMale: 4 },
  8: { rosterSize: 8, minFemale: 3, minMale: 4 },
  9: { rosterSize: 8, minFemale: 3, minMale: 4 },
  10: { rosterSize: 6, minFemale: 2, minMale: 2 },
  11: { rosterSize: 6, minFemale: 2, minMale: 2 },
  12: { rosterSize: 5, minFemale: 2, minMale: 2 },
};

/**
 * Road to SummerSlam 2026 beta only: roster caps for 3–6 factions (tighter ladder than legacy 7-team baseline).
 */
export const RTS_BETA_ROSTER_RULES_3_TO_6: Record<number, RosterRules> = {
  3: { rosterSize: 13, minFemale: 4, minMale: 5 },
  4: { rosterSize: 11, minFemale: 4, minMale: 4 },
  5: { rosterSize: 9, minFemale: 4, minMale: 4 },
  6: { rosterSize: 8, minFemale: 3, minMale: 4 },
};

/**
 * Include-NXT leagues need deeper rosters because the draft/scoring pool expands.
 * Applies to both Head-to-Head and Total Season Points when `include_nxt` is true.
 */
export const INCLUDE_NXT_ROSTER_RULES_BY_TEAMS: Record<number, RosterRules> = {
  3: { rosterSize: 13, minFemale: 4, minMale: 5 },
  4: { rosterSize: 12, minFemale: 4, minMale: 4 },
  5: { rosterSize: 12, minFemale: 4, minMale: 4 },
  6: { rosterSize: 12, minFemale: 4, minMale: 4 },
  7: { rosterSize: 12, minFemale: 4, minMale: 4 },
  8: { rosterSize: 12, minFemale: 4, minMale: 4 },
  9: { rosterSize: 12, minFemale: 4, minMale: 4 },
  10: { rosterSize: 10, minFemale: 3, minMale: 3 },
  11: { rosterSize: 10, minFemale: 3, minMale: 3 },
  12: { rosterSize: 9, minFemale: 3, minMale: 3 },
};

/**
 * Head-to-Head and Combo (H2H + season points): deeper benches than legacy Total Season Points.
 * Roster size 12 for every supported team count; gender floors align with expanded NXT-inclusive ladder.
 */
export const HEAD_TO_HEAD_ROSTER_RULES_BY_TEAMS: Record<number, RosterRules> = {
  3: { rosterSize: 12, minFemale: 4, minMale: 5 },
  4: { rosterSize: 12, minFemale: 4, minMale: 4 },
  5: { rosterSize: 12, minFemale: 4, minMale: 4 },
  6: { rosterSize: 12, minFemale: 4, minMale: 4 },
  7: { rosterSize: 12, minFemale: 4, minMale: 4 },
  8: { rosterSize: 12, minFemale: 4, minMale: 4 },
  9: { rosterSize: 12, minFemale: 4, minMale: 4 },
  10: { rosterSize: 12, minFemale: 4, minMale: 4 },
  11: { rosterSize: 12, minFemale: 4, minMale: 4 },
  12: { rosterSize: 12, minFemale: 4, minMale: 4 },
};

/**
 * Road to War Games roster ladder (NXT included). Used by both Head-to-Head/Combo
 * and Total Season Points R2WG leagues. Deeper pool → bigger benches for smaller
 * leagues, tapering as team count grows: 4 teams → 14, 5/6 → 12, 7/8 → 10
 * wrestlers, each with a floor of 4 women. (TSP is 3–6 teams; H2H is 4–8.)
 */
export const HEAD_TO_HEAD_NXT_ROSTER_RULES_BY_TEAMS: Record<number, RosterRules> = {
  3: { rosterSize: 14, minFemale: 4, minMale: 4 },
  4: { rosterSize: 14, minFemale: 4, minMale: 4 },
  5: { rosterSize: 12, minFemale: 4, minMale: 4 },
  6: { rosterSize: 12, minFemale: 4, minMale: 4 },
  7: { rosterSize: 10, minFemale: 4, minMale: 4 },
  8: { rosterSize: 10, minFemale: 4, minMale: 4 },
  9: { rosterSize: 10, minFemale: 4, minMale: 4 },
  10: { rosterSize: 10, minFemale: 4, minMale: 4 },
  11: { rosterSize: 10, minFemale: 4, minMale: 4 },
  12: { rosterSize: 10, minFemale: 4, minMale: 4 },
};

/** Leagues that use {@link HEAD_TO_HEAD_ROSTER_RULES_BY_TEAMS} instead of the Total Season Points ladder. */
export function leagueUsesHeadToHeadStyleRosterRules(leagueType: string | null | undefined): boolean {
  return leagueType === "head_to_head" || leagueType === "combo";
}

/**
 * @deprecated Use LEGACY_ROSTER_RULES_BY_TEAMS + RTS_BETA_ROSTER_RULES_3_TO_6 via getRosterRulesForLeague.
 * Merged view for debugging/docs only — do not use for new code.
 */
export const ROSTER_RULES_BY_TEAMS: Record<number, RosterRules> = {
  ...RTS_BETA_ROSTER_RULES_3_TO_6,
  ...LEGACY_ROSTER_RULES_BY_TEAMS,
};

/**
 * Active wrestlers per event (line-up size) by roster size.
 * Managers choose this many wrestlers to count for each event; the rest are benched.
 */
export const ACTIVE_PER_EVENT_BY_ROSTER_SIZE: Record<number, number> = {
  15: 8,
  14: 8,
  13: 7,
  12: 7,
  11: 6,
  10: 8,
  9: 5,
  8: 6,
  6: 4,
  5: 4,
  4: 4,
};

/**
 * Get roster rules for a league based on team count and season.
 *
 * - `league_type` **head_to_head** or **combo**: {@link HEAD_TO_HEAD_ROSTER_RULES_BY_TEAMS} (roster 12 for 3–12 teams),
 *   or {@link HEAD_TO_HEAD_NXT_ROSTER_RULES_BY_TEAMS} when NXT is included.
 * - Road to War Games (any league_type): {@link HEAD_TO_HEAD_NXT_ROSTER_RULES_BY_TEAMS} (NXT always included).
 * - Road to SummerSlam (`season_slug === road-to-summerslam`) with 3–6 teams: RTS beta caps.
 * - All other seasons (including Total Season Points test leagues in other seasons): legacy rules.
 *   For 3–6 teams, legacy uses the same rules as a 7-team league (roster 10 / mins 4F+4M).
 * - 7–12 teams: same legacy ladder for every season.
 */
export function getRosterRulesForLeague(
  teamCount: number,
  seasonSlug?: string | null,
  includeNxt?: boolean | null,
  leagueType?: string | null,
  leagueSlug?: string | null
): RosterRules | null {
  // Salary cap leagues may run with 1–2 managers during setup/testing; cap rules do not depend on team count.
  if (leagueUsesSalaryCap(leagueType)) {
    return { rosterSize: salaryCapMaxRosterSize(leagueSlug), minFemale: 0, minMale: 0 };
  }
  if (teamCount < MIN_LEAGUE_TEAMS || teamCount > MAX_LEAGUE_TEAMS) {
    return null;
  }
  if (leagueUsesHeadToHeadStyleRosterRules(leagueType)) {
    // Gate the NXT ladder by season, not the include_nxt flag: pre-R2WG H2H
    // leagues (e.g. the RTSS H2H test league) run with NXT enabled but must
    // keep their original roster sizes for the rest of their season.
    if (isRoadToWarGamesSeasonSlug(seasonSlug) || isRoadToWrestleManiaSeasonSlug(seasonSlug)) {
      return HEAD_TO_HEAD_NXT_ROSTER_RULES_BY_TEAMS[teamCount] ?? null;
    }
    return HEAD_TO_HEAD_ROSTER_RULES_BY_TEAMS[teamCount] ?? null;
  }
  // Road to War Games and Road to WrestleMania Total Season Points leagues share the
  // H2H (NXT-included) roster ladder. NXT is always included for those seasons.
  if (isRoadToWarGamesSeasonSlug(seasonSlug) || isRoadToWrestleManiaSeasonSlug(seasonSlug)) {
    return HEAD_TO_HEAD_NXT_ROSTER_RULES_BY_TEAMS[teamCount] ?? null;
  }
  if (includeNxt) {
    return INCLUDE_NXT_ROSTER_RULES_BY_TEAMS[teamCount] ?? null;
  }
  const isRoadToSummerSlam = seasonSlug === ROAD_TO_SUMMERSLAM_SEASON_SLUG;
  if (isRoadToSummerSlam && teamCount >= 3 && teamCount <= 6) {
    return RTS_BETA_ROSTER_RULES_3_TO_6[teamCount] ?? null;
  }
  const legacyKey = teamCount < 7 ? 7 : teamCount;
  return LEGACY_ROSTER_RULES_BY_TEAMS[legacyKey] ?? null;
}

/**
 * Load `season_slug` and compute roster rules in one round-trip (plus member count).
 * Use from server code that only has `leagueId`.
 */
export async function getRosterRulesForLeagueId(
  supabase: Pick<SupabaseClient, "from">,
  leagueId: string
): Promise<RosterRules | null> {
  const [{ count }, { data: league }] = await Promise.all([
    supabase.from("league_members").select("*", { count: "exact", head: true }).eq("league_id", leagueId),
    supabase.from("leagues").select("season_slug, include_nxt, league_type, slug").eq("id", leagueId).maybeSingle(),
  ]);
  const teamCount = count ?? 0;
  const leagueRow = league as { season_slug?: string | null; league_type?: string | null; slug?: string | null } | null;
  const seasonSlug = leagueRow?.season_slug ?? null;
  const leagueType = leagueRow?.league_type ?? null;
  const includeNxt = leagueIncludesNxt(
    league as { include_nxt?: boolean | null; league_type?: string | null } | null
  );
  return getRosterRulesForLeague(teamCount, seasonSlug, includeNxt, leagueType, leagueRow?.slug ?? null);
}

/**
 * Check if a team count is within the allowed league size range.
 */
export function isLeagueSizeValid(teamCount: number): boolean {
  return teamCount >= MIN_LEAGUE_TEAMS && teamCount <= MAX_LEAGUE_TEAMS;
}

/**
 * Get how many wrestlers can be active (count for scoring) per event for a given roster size.
 * Returns undefined if roster size is not in the active-per-event table.
 */
export function getActivePerEvent(rosterSize: number): number | undefined {
  return ACTIVE_PER_EVENT_BY_ROSTER_SIZE[rosterSize];
}
