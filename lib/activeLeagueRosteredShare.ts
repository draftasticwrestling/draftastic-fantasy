import { getCivilYmdInPst } from "@/lib/pstCivilTime";
import { getAdminClient } from "@/lib/supabase/admin";

export type ActiveLeagueRosteredShare = {
  /** 0–100. Missing wrestlers are on no teams. */
  percentByWrestlerId: Record<string, number>;
  countByWrestlerId: Record<string, number>;
  /** Teams with at least one wrestler currently rostered. */
  teamCount: number;
};

const EMPTY_SHARE: ActiveLeagueRosteredShare = {
  percentByWrestlerId: {},
  countByWrestlerId: {},
  teamCount: 0,
};

const CACHE_TTL_MS = 5 * 60 * 1000;
let cached: { expires: number; value: ActiveLeagueRosteredShare } | null = null;

type RosterRow = { league_id: string; user_id: string; wrestler_id: string };

/** One team is one manager in one league. A wrestler counts once per team. */
export function rosteredShareFromRosterRows(rows: RosterRow[]): ActiveLeagueRosteredShare {
  const teams = new Set<string>();
  const teamsByWrestler = new Map<string, Set<string>>();
  for (const row of rows) {
    const leagueId = String(row.league_id ?? "").trim();
    const userId = String(row.user_id ?? "").trim();
    const wrestlerId = String(row.wrestler_id ?? "").trim();
    if (!leagueId || !userId || !wrestlerId) continue;
    const teamKey = `${leagueId}:${userId}`;
    teams.add(teamKey);
    let owners = teamsByWrestler.get(wrestlerId);
    if (!owners) {
      owners = new Set();
      teamsByWrestler.set(wrestlerId, owners);
    }
    owners.add(teamKey);
  }
  const teamCount = teams.size;
  const percentByWrestlerId: Record<string, number> = {};
  const countByWrestlerId: Record<string, number> = {};
  if (teamCount === 0) return EMPTY_SHARE;
  for (const [wrestlerId, owners] of teamsByWrestler) {
    countByWrestlerId[wrestlerId] = owners.size;
    percentByWrestlerId[wrestlerId] = (owners.size / teamCount) * 100;
  }
  return { percentByWrestlerId, countByWrestlerId, teamCount };
}

function ymd(value: string | null | undefined): string | null {
  const sliced = value ? value.slice(0, 10) : "";
  return /^\d{4}-\d{2}-\d{2}$/.test(sliced) ? sliced : null;
}

async function activeLeagueIds(today: string): Promise<string[]> {
  const admin = getAdminClient();
  if (!admin) return [];
  const withInactive = await admin
    .from("leagues")
    .select("id, end_date, is_inactive")
    .eq("is_archived", false)
    .eq("draft_status", "completed");
  const rows =
    withInactive.error && /is_inactive|column/i.test(withInactive.error.message ?? "")
      ? (
          await admin
            .from("leagues")
            .select("id, end_date")
            .eq("is_archived", false)
            .eq("draft_status", "completed")
        ).data
      : withInactive.data;
  const ids: string[] = [];
  for (const row of (rows ?? []) as Array<{ id?: string; end_date?: string | null; is_inactive?: boolean | null }>) {
    if (row.is_inactive) continue;
    const end = ymd(row.end_date);
    if (end && end < today) continue;
    if (row.id) ids.push(row.id);
  }
  return ids;
}

async function currentRosterRows(leagueIds: string[]): Promise<RosterRow[]> {
  const admin = getAdminClient();
  if (!admin || leagueIds.length === 0) return [];
  const out: RosterRow[] = [];
  const pageSize = 1000;
  for (let i = 0; i < leagueIds.length; i += 80) {
    const chunk = leagueIds.slice(i, i + 80);
    let from = 0;
    while (true) {
      const { data, error } = await admin
        .from("league_rosters")
        .select("league_id, user_id, wrestler_id")
        .in("league_id", chunk)
        .is("released_at", null)
        .range(from, from + pageSize - 1);
      if (error) throw error;
      const batch = (data ?? []) as RosterRow[];
      out.push(...batch);
      if (batch.length < pageSize) break;
      from += pageSize;
    }
  }
  return out;
}

/**
 * Share of teams, across active public and private leagues, that currently roster each wrestler.
 * A league is active when its draft is complete, it is not archived or inactive, and its season
 * has not ended. A team is one manager in one of those leagues with at least one wrestler rostered.
 */
export async function getActiveLeagueRosteredShare(): Promise<ActiveLeagueRosteredShare> {
  if (cached && cached.expires > Date.now()) return cached.value;
  const today = getCivilYmdInPst(Date.now());
  const leagueIds = await activeLeagueIds(today);
  const rows = await currentRosterRows(leagueIds);
  const value = rosteredShareFromRosterRows(rows);
  cached = { expires: Date.now() + CACHE_TTL_MS, value };
  return value;
}
