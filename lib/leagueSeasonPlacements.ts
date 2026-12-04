import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { salaryCapHeadToHeadBreaksTiesWithSeasonPoints } from "@/lib/beatTheFoundersLeague";
import { RTS_2026_LEAGUE_END_DATE } from "@/lib/beltRts2026JulyDeferral";
import { getWeeksInRange } from "@/lib/fantasyWeekBounds";
import {
  getLeagueWeeklyMatchups,
  getPlayoffBracket,
  getPointsByOwnerForLeagueWithBonuses,
  getXpSeededMemberUserIds,
} from "@/lib/leagueMatchups";
import {
  LEGACY_LEAGUE_2025_BELT_SRC,
  LEGACY_LEAGUE_2026_BELT_SRC,
  ORIGINAL_LEGACY_LEAGUE_NAME,
  ORIGINAL_LEGACY_LEAGUE_SEASON_SLUG,
  PUBLIC_LEAGUE_CHAMPIONSHIP_BANNER_SRC,
  ROAD_TO_SUMMERSLAM_BANNER_SRC,
  ROAD_TO_SUMMERSLAM_SEASON_SLUG,
  getLeagueSeasonBelt,
  isRoadToWarGamesSeasonSlug,
} from "@/lib/leagueStructure";
import { ROAD_TO_WAR_GAMES_2026 } from "@/lib/leagueSeasons";
import { isPastEndOfDayPst, getCivilYmdInPst } from "@/lib/pstCivilTime";
import { getEffectiveLeagueStartDate } from "@/lib/leagues";
import { applyLeaguePlacementXp, hasLeaguePlacementXp } from "@/lib/xp/leaguePlacementGrants";

/** Season key for RTSS 2026 placements + XP idempotency. */
export const RTSS_2026_SEASON_KEY = "road-to-summerslam-2026";

/** Season key for Road to War Games 2026 placements + XP idempotency. */
export const RTWG_2026_SEASON_KEY = "road-to-war-games-2026";

/** Build a stable season_key from season_slug + end year. */
export function seasonKeyForLeague(league: {
  season_slug?: string | null;
  end_date?: string | null;
}): string {
  const slug = String(league.season_slug ?? "").trim() || "season";
  const year = (league.end_date ?? "").slice(0, 4);
  if (slug === ROAD_TO_SUMMERSLAM_SEASON_SLUG && year === "2026") return RTSS_2026_SEASON_KEY;
  if (isRoadToWarGamesSeasonSlug(slug) && year === "2026") return RTWG_2026_SEASON_KEY;
  return year ? `${slug}-${year}` : slug;
}

export type LeagueForPlacementResolve = {
  id: string;
  name: string | null;
  slug: string | null;
  league_type: string | null;
  draft_type?: string | null;
  season_slug: string | null;
  start_date: string | null;
  end_date: string | null;
  draft_date: string | null;
  draft_status: string | null;
  max_teams: number | null;
  visibility_type: string | null;
  is_archived?: boolean | null;
};

export type ResolvedLeagueChampion = {
  userId: string;
  points: number;
  teamCount: number;
  method: "points" | "h2h_playoff";
};

export type LeagueSeasonPlacementRow = {
  league_id: string;
  season_key: string;
  user_id: string;
  placement: number;
  points: number;
  determined_at: string;
};

export type ChampionDisplayRow = {
  userId: string;
  displayName: string;
  leagueId: string;
  leagueName: string;
  leagueSlug: string;
  visibility: "public" | "private";
  points: number;
  beltSrc: string;
  beltAlt: string;
  seasonKey: string;
  seasonSlug: string | null;
  earnedAt: string | null;
};

/** Any finished league of 3 or more factions can earn win XP. 6+ pays the 6-team amount. */
function payableWinTeamCount(n: number): number | null {
  if (!Number.isInteger(n) || n < 3) return null;
  return n;
}

function pickPointsChampion(pointsByUserId: Record<string, number>): { userId: string; points: number } | null {
  const ranked = Object.entries(pointsByUserId)
    .map(([userId, points]) => ({ userId, points: Number(points || 0) }))
    .sort((a, b) => b.points - a.points || a.userId.localeCompare(b.userId));
  return ranked[0] ?? null;
}

/**
 * Resolve the champion for one league after season end.
 * Returns null when the season is not over yet, or H2H final is not decided.
 */
export async function resolveLeagueChampion(
  league: LeagueForPlacementResolve,
  admin: SupabaseClient
): Promise<ResolvedLeagueChampion | null> {
  const endYmd = (league.end_date ?? "").slice(0, 10);
  if (!endYmd || !isPastEndOfDayPst(endYmd)) return null;
  if ((league.draft_status ?? "") !== "completed") return null;

  const { data: memberRows, error: memberErr } = await admin
    .from("league_members")
    .select("user_id")
    .eq("league_id", league.id);
  if (memberErr || !memberRows?.length) return null;

  const memberUserIds = (memberRows as Array<{ user_id: string }>)
    .map((r) => r.user_id)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  if (memberUserIds.length < 2) return null;

  const pointsByUserId = await getPointsByOwnerForLeagueWithBonuses(league.id, admin);
  const leagueType = league.league_type ?? null;

  if (leagueType === "head_to_head" || leagueType === "combo" || leagueType === "salary_cap_h2h") {
    const leagueStart = getEffectiveLeagueStartDate(league);
    const leagueEnd = league.end_date ?? "";
    if (!leagueStart || !leagueEnd) return null;
    const weeks = getWeeksInRange(leagueStart, leagueEnd);
    if (weeks.length === 0) return null;

    const [matchups, seededMemberUserIds] = await Promise.all([
      getLeagueWeeklyMatchups(league.id, admin),
      getXpSeededMemberUserIds(memberUserIds, admin),
    ]);
    const bracket = getPlayoffBracket({
      weekStarts: weeks,
      memberUserIds,
      seededMemberUserIds,
      maxTeams: league.max_teams ?? null,
      draftStatus: league.draft_status ?? null,
      weeklyResults: matchups,
      breakTiedWeeksWithSeasonPoints: salaryCapHeadToHeadBreaksTiesWithSeasonPoints(leagueType, league.slug),
      leagueSlug: league.slug,
    });
    const champUserId = bracket?.champion?.userId ?? null;
    if (!champUserId) return null;
    return {
      userId: champUserId,
      points: Number(pointsByUserId[champUserId] ?? 0),
      teamCount: memberUserIds.length,
      method: "h2h_playoff",
    };
  }

  const top = pickPointsChampion(pointsByUserId);
  if (!top) return null;
  return {
    userId: top.userId,
    points: top.points,
    teamCount: memberUserIds.length,
    method: "points",
  };
}

export async function upsertLeagueChampionPlacement(
  admin: SupabaseClient,
  args: {
    leagueId: string;
    seasonKey: string;
    userId: string;
    points: number;
    placement?: number;
  }
): Promise<{ error: string | null }> {
  const placement = args.placement ?? 1;
  const { error } = await admin.from("league_season_placements").upsert(
    {
      league_id: args.leagueId,
      season_key: args.seasonKey,
      user_id: args.userId,
      placement,
      points: args.points,
      determined_at: new Date().toISOString(),
    },
    { onConflict: "league_id,season_key,placement" }
  );
  return { error: error?.message ?? null };
}

export async function listRtss2026EligibleLeagues(
  admin: SupabaseClient
): Promise<LeagueForPlacementResolve[]> {
  const { data, error } = await admin
    .from("leagues")
    .select(
      "id, name, slug, league_type, draft_type, season_slug, start_date, end_date, draft_date, draft_status, max_teams, visibility_type, is_archived"
    )
    .eq("season_slug", ROAD_TO_SUMMERSLAM_SEASON_SLUG)
    .eq("end_date", RTS_2026_LEAGUE_END_DATE)
    .eq("draft_status", "completed")
    .eq("is_archived", false);
  if (error || !data) return [];
  return data as LeagueForPlacementResolve[];
}

export async function hasChampionPlacement(
  admin: SupabaseClient,
  leagueId: string,
  seasonKey: string
): Promise<boolean> {
  const { data } = await admin
    .from("league_season_placements")
    .select("id")
    .eq("league_id", leagueId)
    .eq("season_key", seasonKey)
    .eq("placement", 1)
    .maybeSingle();
  return Boolean(data);
}

/**
 * Finalize one league: resolve champion, upsert placement, award win XP.
 * Leagues of 6 or more pay the 6-team win amount (950). Idempotent when a placement
 * row already exists; missing win XP for that champion is granted on the daily pass.
 */
export async function finalizeLeagueChampionPlacement(
  admin: SupabaseClient,
  league: LeagueForPlacementResolve,
  opts?: { seasonKey?: string; dryRun?: boolean; force?: boolean }
): Promise<{
  status: "recorded" | "skipped" | "pending" | "error";
  champion?: ResolvedLeagueChampion;
  message: string;
}> {
  const seasonKey = opts?.seasonKey ?? seasonKeyForLeague(league);
  const dryRun = Boolean(opts?.dryRun);

  if (!opts?.force && (await hasChampionPlacement(admin, league.id, seasonKey))) {
    return { status: "skipped", message: `already recorded league=${league.slug ?? league.id}` };
  }

  const champion = await resolveLeagueChampion(league, admin);
  if (!champion) {
    return {
      status: "pending",
      message: `champion not ready league=${league.slug ?? league.id} (season not over or H2H final pending)`,
    };
  }

  if (dryRun) {
    return {
      status: "recorded",
      champion,
      message: `dry-run would record league=${league.slug ?? league.id} user=${champion.userId} pts=${champion.points} via=${champion.method}`,
    };
  }

  const { error } = await upsertLeagueChampionPlacement(admin, {
    leagueId: league.id,
    seasonKey,
    userId: champion.userId,
    points: champion.points,
    placement: 1,
  });
  if (error) {
    return { status: "error", champion, message: error };
  }

  const teamCount = payableWinTeamCount(champion.teamCount);
  if (teamCount) {
    await applyLeaguePlacementXp(admin, {
      userId: champion.userId,
      leagueId: league.id,
      seasonKey,
      placement: 1,
      teamCount,
    });
  }

  return {
    status: "recorded",
    champion,
    message: `recorded league=${league.slug ?? league.id} user=${champion.userId} pts=${champion.points} via=${champion.method}`,
  };
}

/**
 * Resolve champion for a finished league without requiring draft_status=completed.
 * Used for historical/admin test leagues that ended with standings but odd draft flags.
 */
export async function resolveLeagueChampionAllowIncompleteDraft(
  league: LeagueForPlacementResolve,
  admin: SupabaseClient
): Promise<ResolvedLeagueChampion | null> {
  return resolveLeagueChampion({ ...league, draft_status: "completed" }, admin);
}

export async function finalizeAllRtss2026Champions(
  admin: SupabaseClient,
  opts?: { dryRun?: boolean; force?: boolean; leagueIds?: Set<string> | null }
): Promise<Array<{ leagueId: string; status: string; message: string }>> {
  const leagues = await listRtss2026EligibleLeagues(admin);
  const out: Array<{ leagueId: string; status: string; message: string }> = [];
  for (const league of leagues) {
    if (opts?.leagueIds && !opts.leagueIds.has(league.id)) continue;
    const result = await finalizeLeagueChampionPlacement(admin, league, {
      dryRun: opts?.dryRun,
      force: opts?.force,
      seasonKey: RTSS_2026_SEASON_KEY,
    });
    out.push({ leagueId: league.id, status: result.status, message: result.message });
  }
  return out;
}

const LEAGUE_SELECT_FOR_PLACEMENT =
  "id, name, slug, league_type, draft_type, season_slug, start_date, end_date, draft_date, draft_status, max_teams, visibility_type, is_archived";

/**
 * Completed, non-archived leagues whose end_date has passed end-of-day Pacific.
 * Used by the daily finalize cron so every season (not only RTSS 2026) gets placements.
 */
export async function listLeaguesDueForChampionFinalization(
  admin: SupabaseClient
): Promise<LeagueForPlacementResolve[]> {
  const todayYmd = getCivilYmdInPst(Date.now());
  const { data, error } = await admin
    .from("leagues")
    .select(LEAGUE_SELECT_FOR_PLACEMENT)
    .eq("draft_status", "completed")
    .eq("is_archived", false)
    .not("end_date", "is", null)
    .lte("end_date", todayYmd);
  if (error || !data) return [];
  return (data as LeagueForPlacementResolve[]).filter((league) => {
    const endYmd = (league.end_date ?? "").slice(0, 10);
    return Boolean(endYmd) && isPastEndOfDayPst(endYmd);
  });
}

/**
 * Grant win XP for champions already stored in league_season_placements.
 * Covers archived leagues the daily due-list no longer visits, and leagues whose
 * champion was saved before a 7+ team win paid anything. Idempotent per league and user.
 */
export async function awardMissingChampionWinXp(
  admin: SupabaseClient,
  opts?: { dryRun?: boolean }
): Promise<{ checked: number; awarded: number }> {
  const { data, error } = await admin
    .from("league_season_placements")
    .select("league_id, season_key, user_id")
    .eq("placement", 1);
  if (error || !data?.length) return { checked: 0, awarded: 0 };

  const leagueIds = [...new Set(data.map((row) => row.league_id))];
  const { data: members } = await admin.from("league_members").select("league_id").in("league_id", leagueIds);
  const teamCountByLeague = new Map<string, number>();
  for (const member of members ?? []) {
    const leagueId = String((member as { league_id: string }).league_id);
    teamCountByLeague.set(leagueId, (teamCountByLeague.get(leagueId) ?? 0) + 1);
  }

  let awarded = 0;
  for (const row of data) {
    const teamCount = payableWinTeamCount(teamCountByLeague.get(row.league_id) ?? 0);
    if (!teamCount) continue;
    const alreadyPaid = await hasLeaguePlacementXp(admin, {
      userId: row.user_id,
      leagueId: row.league_id,
      placement: 1,
    });
    if (alreadyPaid) continue;
    awarded += 1;
    if (opts?.dryRun) continue;
    await applyLeaguePlacementXp(admin, {
      userId: row.user_id,
      leagueId: row.league_id,
      seasonKey: row.season_key,
      placement: 1,
      teamCount,
    });
  }
  return { checked: data.length, awarded };
}

/**
 * Idempotent batch finalize for any due league. Skips leagues that already have a champion
 * placement for their season key; leaves H2H finals as pending until the bracket is decided.
 * Then grants any recorded win that never received XP, including archived leagues.
 */
export async function finalizeDueLeagueChampions(
  admin: SupabaseClient,
  opts?: { dryRun?: boolean; force?: boolean; limit?: number }
): Promise<{
  leagues: number;
  recorded: number;
  skipped: number;
  pending: number;
  error: number;
  winXpAwarded: number;
  results: Array<{ leagueId: string; status: string; message: string }>;
}> {
  const leagues = await listLeaguesDueForChampionFinalization(admin);
  const limit = opts?.limit && opts.limit > 0 ? opts.limit : leagues.length;
  const slice = leagues.slice(0, limit);
  const results: Array<{ leagueId: string; status: string; message: string }> = [];
  const counts = { recorded: 0, skipped: 0, pending: 0, error: 0 };

  for (const league of slice) {
    const result = await finalizeLeagueChampionPlacement(admin, league, {
      dryRun: opts?.dryRun,
      force: opts?.force,
      seasonKey: seasonKeyForLeague(league),
    });
    results.push({ leagueId: league.id, status: result.status, message: result.message });
    if (result.status in counts) counts[result.status as keyof typeof counts] += 1;
  }

  const missingWins = await awardMissingChampionWinXp(admin, { dryRun: opts?.dryRun });

  return {
    leagues: slice.length,
    ...counts,
    winXpAwarded: missingWins.awarded,
    results,
  };
}

function visibilityLabel(raw: string | null | undefined): "public" | "private" {
  return String(raw ?? "").trim().toLowerCase() === "public" ? "public" : "private";
}

async function loadDisplayNames(
  admin: SupabaseClient,
  userIds: string[]
): Promise<Map<string, string>> {
  const labels = new Map<string, string>();
  const unique = [...new Set(userIds)].filter(Boolean);
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100);
    const { data } = await admin.from("profiles").select("id, display_name").in("id", chunk);
    for (const row of (data ?? []) as Array<{ id: string; display_name: string | null }>) {
      const name = row.display_name?.trim();
      labels.set(row.id, name || "Manager");
    }
  }
  return labels;
}

type PlacementJoinRow = {
  league_id: string;
  season_key: string;
  user_id: string;
  placement: number;
  points: number;
  determined_at?: string | null;
  leagues: {
    name: string | null;
    slug: string | null;
    visibility_type: string | null;
    season_slug: string | null;
    league_type: string | null;
    draft_type: string | null;
    start_date?: string | null;
    end_date?: string | null;
  } | null;
};

/**
 * Any league whose season started during Road to War Games 2026.
 * The hub only lists leagues that already have a recorded champion, so a league
 * that is still running is added after it finishes.
 */
export function countsForRoadToWarGames2026Hub(league: {
  start_date?: string | null;
}): boolean {
  const start = String(league.start_date ?? "").slice(0, 10);
  return (
    start >= ROAD_TO_WAR_GAMES_2026.season_start_ymd && start <= ROAD_TO_WAR_GAMES_2026.season_end_ymd
  );
}

/** Calendar end of the season the belt was won. The save timestamp is only a fallback. */
function seasonEndEarnedAt(endDate: string | null | undefined): string | null {
  const ymd = String(endDate ?? "").slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(ymd) ? ymd : null;
}

function toChampionDisplayRow(
  row: PlacementJoinRow,
  displayName: string
): ChampionDisplayRow | null {
  const league = row.leagues;
  if (!league?.slug) return null;
  const belt =
    getLeagueSeasonBelt({
      slug: league.slug,
      season_slug: league.season_slug,
      league_type: league.league_type,
      draft_type: league.draft_type,
    }) ??
    (league.season_slug === ROAD_TO_SUMMERSLAM_SEASON_SLUG
      ? { src: ROAD_TO_SUMMERSLAM_BANNER_SRC, alt: "Road to SummerSlam" }
      : { src: PUBLIC_LEAGUE_CHAMPIONSHIP_BANNER_SRC, alt: "League Championship" });
  return {
    userId: row.user_id,
    displayName,
    leagueId: row.league_id,
    leagueName: (league.name ?? "").trim() || league.slug,
    leagueSlug: league.slug,
    visibility: visibilityLabel(league.visibility_type),
    points: Number(row.points || 0),
    beltSrc: belt.src,
    beltAlt: belt.alt,
    seasonKey: row.season_key,
    seasonSlug: league.season_slug,
    earnedAt: seasonEndEarnedAt(league.end_date) ?? row.determined_at ?? null,
  };
}

/** Hub: all RTSS 2026 champions (public + private). */
export async function listSeasonChampionsForHub(
  admin: SupabaseClient,
  seasonKey: string = RTSS_2026_SEASON_KEY
): Promise<ChampionDisplayRow[]> {
  const { data, error } = await admin
    .from("league_season_placements")
    .select(
      "league_id, season_key, user_id, placement, points, leagues!inner(name, slug, visibility_type, season_slug, league_type, draft_type)"
    )
    .eq("season_key", seasonKey)
    .eq("placement", 1);
  if (error || !data) return [];

  const rows = data as unknown as PlacementJoinRow[];
  const names = await loadDisplayNames(
    admin,
    rows.map((r) => r.user_id)
  );
  const out: ChampionDisplayRow[] = [];
  for (const row of rows) {
    const display = toChampionDisplayRow(row, names.get(row.user_id) ?? "Manager");
    if (display) out.push(display);
  }
  out.sort(
    (a, b) =>
      b.points - a.points ||
      a.displayName.localeCompare(b.displayName) ||
      a.leagueName.localeCompare(b.leagueName)
  );
  return out;
}

/** Hub after Survivor Series: champions of every league that started during Road to War Games. */
export async function listRoadToWarGames2026ChampionsForHub(
  admin: SupabaseClient
): Promise<ChampionDisplayRow[]> {
  const { data, error } = await admin
    .from("league_season_placements")
    .select(
      "league_id, season_key, user_id, placement, points, leagues!inner(name, slug, visibility_type, season_slug, league_type, draft_type, start_date, end_date)"
    )
    .eq("placement", 1);
  if (error || !data) return [];

  const rows = (data as unknown as PlacementJoinRow[]).filter((row) =>
    row.leagues ? countsForRoadToWarGames2026Hub(row.leagues) : false
  );
  const names = await loadDisplayNames(
    admin,
    rows.map((r) => r.user_id)
  );
  const out: ChampionDisplayRow[] = [];
  for (const row of rows) {
    const display = toChampionDisplayRow(row, names.get(row.user_id) ?? "Manager");
    if (display) out.push(display);
  }
  out.sort(
    (a, b) =>
      b.points - a.points ||
      a.displayName.localeCompare(b.displayName) ||
      a.leagueName.localeCompare(b.leagueName)
  );
  return out;
}

/** Kayfabe King won the first two seasons of the league that inspired this site. */
const ORIGINAL_LEGACY_LEAGUE_CHAMPION_USER_ID = "a7d23655-163c-4726-9435-fee99693d51f";

function originalLegacyLeagueChampionships(userId: string, displayName: string): ChampionDisplayRow[] {
  if (userId !== ORIGINAL_LEGACY_LEAGUE_CHAMPION_USER_ID) return [];
  const row = (year: 2025 | 2026, src: string): ChampionDisplayRow => ({
    userId,
    displayName,
    leagueId: "original-legacy-league",
    leagueName: ORIGINAL_LEGACY_LEAGUE_NAME,
    leagueSlug: "",
    visibility: "private",
    points: 0,
    beltSrc: src,
    beltAlt: `${ORIGINAL_LEGACY_LEAGUE_NAME} ${year}`,
    seasonKey: `legacy-league-${year}`,
    seasonSlug: ORIGINAL_LEGACY_LEAGUE_SEASON_SLUG,
    earnedAt: `${year}-04-01`,
  });
  return [
    row(2026, LEGACY_LEAGUE_2026_BELT_SRC),
    row(2025, LEGACY_LEAGUE_2025_BELT_SRC),
  ];
}

/** Account: championship wins for one user (all seasons). */
export async function listUserChampionshipWins(
  admin: SupabaseClient,
  userId: string
): Promise<ChampionDisplayRow[]> {
  const { data, error } = await admin
    .from("league_season_placements")
    .select(
      "league_id, season_key, user_id, placement, points, determined_at, leagues!inner(name, slug, visibility_type, season_slug, league_type, draft_type, end_date)"
    )
    .eq("user_id", userId)
    .eq("placement", 1)
    .order("determined_at", { ascending: false });

  const rows = (!error && data ? data : []) as unknown as PlacementJoinRow[];
  const names = await loadDisplayNames(admin, [userId]);
  const displayName = names.get(userId) ?? "Manager";
  const out: ChampionDisplayRow[] = [];
  for (const row of rows) {
    const display = toChampionDisplayRow(row, displayName);
    if (display) out.push(display);
  }
  out.push(...originalLegacyLeagueChampionships(userId, displayName));
  out.sort((a, b) => (b.earnedAt ?? "").localeCompare(a.earnedAt ?? ""));
  return out;
}
