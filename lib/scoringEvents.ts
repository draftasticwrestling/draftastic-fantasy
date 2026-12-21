import { cache as reactCache } from "react";
import { unstable_cache } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  EVENT_STATUSES_FOR_SCORING,
  EVENT_STATUSES_FOR_WEEK_SCHEDULE,
  SCORING_EVENTS_FETCH_LIMIT,
} from "@/lib/eventsScoring";
import { BELT_REIGN_INFERENCE_EVENTS_FROM } from "@/lib/scoring/endOfMonthBeltPoints.js";

export type ScoringEventRow = {
  id: string;
  name: string;
  date: string;
  broadcast_start_ts?: string | null;
  matches?: object[];
  status?: string | null;
};

const cacheFn: <T extends (...args: never[]) => unknown>(fn: T) => T =
  typeof reactCache === "function"
    ? (reactCache as <T extends (...args: never[]) => unknown>(fn: T) => T)
    : ((fn) => fn);

async function scoringClient(): Promise<SupabaseClient> {
  return getAdminClient() ?? (await createClient());
}

async function fetchEvents(params: {
  statuses: readonly string[];
  fromDate?: string;
  toDate?: string;
}): Promise<ScoringEventRow[]> {
  const supabase = await scoringClient();
  let query = supabase
    .from("events")
    .select("id, name, date, broadcast_start_ts, matches, status")
    .in("status", [...params.statuses])
    .order("date", { ascending: true })
    .limit(SCORING_EVENTS_FETCH_LIMIT);
  if (params.fromDate) query = query.gte("date", params.fromDate);
  if (params.toDate) query = query.lte("date", params.toDate);
  const primary = await query;
  if (!primary.error) return normalizeScoringEventRows(primary.data ?? []);
  if (!/column.*broadcast_start_ts does not exist/i.test(primary.error.message ?? "")) {
    return [];
  }
  let fallback = supabase
    .from("events")
    .select("id, name, date, matches, status")
    .in("status", [...params.statuses])
    .order("date", { ascending: true })
    .limit(SCORING_EVENTS_FETCH_LIMIT);
  if (params.fromDate) fallback = fallback.gte("date", params.fromDate);
  if (params.toDate) fallback = fallback.lte("date", params.toDate);
  const retry = await fallback;
  return normalizeScoringEventRows(retry.data ?? []);
}

function normalizeScoringEventRows(rows: unknown[]): ScoringEventRow[] {
  return rows.map((row) => {
    const event = row as {
      id?: string;
      name?: string | null;
      date?: string | null;
      broadcast_start_ts?: string | null;
      matches?: object[] | null;
      status?: string | null;
    };
    return {
      id: String(event.id ?? ""),
      name: event.name ?? "",
      date: event.date ?? "",
      broadcast_start_ts: event.broadcast_start_ts,
      matches: event.matches ?? undefined,
      status: event.status,
    };
  });
}

const readScoringEventsCached = unstable_cache(
  async (): Promise<ScoringEventRow[]> => fetchEvents({ statuses: EVENT_STATUSES_FOR_SCORING }),
  ["scoring-events-completed-live-v1"],
  { revalidate: 60, tags: ["scoring-events"] }
);

const readBeltTimelineEventsCached = unstable_cache(
  async (endDate: string, weeklyBelt: boolean): Promise<ScoringEventRow[]> =>
    fetchEvents({
      statuses: weeklyBelt ? EVENT_STATUSES_FOR_WEEK_SCHEDULE : EVENT_STATUSES_FOR_SCORING,
      fromDate: BELT_REIGN_INFERENCE_EVENTS_FROM,
      toDate: endDate || "2099-12-31",
    }),
  ["belt-timeline-events-v1"],
  { revalidate: 60, tags: ["scoring-events"] }
);

/** Completed and live events with match payloads, shared across scoring callers. */
export const getScoringEvents = cacheFn(async (): Promise<ScoringEventRow[]> => {
  if (getAdminClient()) return readScoringEventsCached();
  return fetchEvents({ statuses: EVENT_STATUSES_FOR_SCORING });
});

/** Event timeline used for title-reign inference and weekly belt locks. */
export const getBeltTimelineEvents = cacheFn(
  async (endDate: string, weeklyBelt: boolean): Promise<ScoringEventRow[]> => {
    if (getAdminClient()) return readBeltTimelineEventsCached(endDate || "2099-12-31", weeklyBelt);
    return fetchEvents({
      statuses: weeklyBelt ? EVENT_STATUSES_FOR_WEEK_SCHEDULE : EVENT_STATUSES_FOR_SCORING,
      fromDate: BELT_REIGN_INFERENCE_EVENTS_FROM,
      toDate: endDate || "2099-12-31",
    });
  }
);

export function scoringCacheTtlMs(fingerprint: string): number {
  const liveCount = Number(fingerprint.split(":")[1] ?? 0);
  return liveCount > 0 ? 30_000 : 300_000;
}

export async function getLeagueScoringFingerprint(leagueId: string): Promise<string> {
  const supabase = await scoringClient();
  const [events, liveEvents, rosterCount, latestAcquiredRows, latestReleasedRows, lockedPicks] = await Promise.all([
    supabase.from("events").select("id", { count: "exact", head: true }).in("status", [...EVENT_STATUSES_FOR_SCORING]),
    supabase.from("events").select("id", { count: "exact", head: true }).eq("status", "live"),
    supabase
      .from("league_rosters")
      .select("user_id", { count: "exact", head: true })
      .eq("league_id", leagueId)
      .is("released_at", null),
    supabase
      .from("league_rosters")
      .select("acquired_at")
      .eq("league_id", leagueId)
      .order("acquired_at", { ascending: false })
      .limit(1),
    supabase
      .from("league_rosters")
      .select("released_at")
      .eq("league_id", leagueId)
      .not("released_at", "is", null)
      .order("released_at", { ascending: false })
      .limit(1),
    supabase
      .from("league_multiplier_picks")
      .select("user_id", { count: "exact", head: true })
      .eq("league_id", leagueId)
      .not("locked_at", "is", null),
  ]);
  const latestAcquired = (latestAcquiredRows.data ?? [])[0] as { acquired_at?: string | null } | undefined;
  const latestReleased = (latestReleasedRows.data ?? [])[0] as { released_at?: string | null } | undefined;
  return [
    events.count ?? 0,
    liveEvents.count ?? 0,
    rosterCount.count ?? 0,
    latestAcquired?.acquired_at ?? "",
    latestReleased?.released_at ?? "",
    lockedPicks.error ? "nopicks" : (lockedPicks.count ?? 0),
  ].join(":");
}
