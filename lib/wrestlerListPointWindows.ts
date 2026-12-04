import type { SupabaseClient } from "@supabase/supabase-js";
import { EVENT_STATUSES_FOR_SCORING } from "@/lib/eventsScoring";
import { extraPointWindows } from "@/lib/wrestlerPointsPeriods";
import { aggregateWrestlerMatchStats } from "@/lib/scoring/aggregateWrestlerMatchStats.js";
import { aggregateWrestlerPoints } from "@/lib/scoring/aggregateWrestlerPoints.js";
import {
  mergeGetMatchStatsForWrestler,
  mergeGetMonthlyBeltForWrestler,
  mergeGetPointsForWrestler,
} from "@/lib/scoring/draftAliasListMerge";
import { computeHybridBeltHoldBySlugForYmdRange } from "@/lib/scoring/endOfMonthBeltPoints.js";
import { classifyEventType, EVENT_TYPES } from "@/lib/scoring/parsers/eventClassifier.js";

type EventRow = { id: string; name: string; date: string; matches?: object[] };

export type WrestlerPeriodStats = {
  rsPoints: number;
  plePoints: number;
  beltPoints: number;
  totalPoints: number;
  mw: number;
  win: number;
  loss: number;
  nc: number;
  dqw: number;
  dql: number;
  hasNxtPoints: boolean;
  hasNxtStats: boolean;
};

type WindowAggregate = {
  id: string;
  points: ReturnType<typeof aggregateWrestlerPoints>;
  pointsMain: ReturnType<typeof aggregateWrestlerPoints>;
  stats: ReturnType<typeof aggregateWrestlerMatchStats>;
  statsMain: ReturnType<typeof aggregateWrestlerMatchStats>;
  belts: Record<string, number>;
};

function finite(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

function isNxtStandalone(event: EventRow): boolean {
  const eventType = classifyEventType(event.name ?? "", event.id ?? "");
  return eventType === EVENT_TYPES.NXT || String(eventType).startsWith("nxt-");
}

export function aggregateListPointWindows(
  events: EventRow[],
  brandBySlug: Record<string, string | null | undefined> | null | undefined,
  reigns: unknown[],
  nowMs = Date.now()
): WindowAggregate[] {
  return extraPointWindows(nowMs).map((window) => {
    const slice = events.filter((event) => {
      const ymd = String(event.date ?? "").slice(0, 10);
      return ymd >= window.fromYmd && ymd <= window.toYmd;
    });
    const main = slice.filter((event) => !isNxtStandalone(event));
    return {
      id: window.id,
      points: aggregateWrestlerPoints(slice, brandBySlug),
      pointsMain: aggregateWrestlerPoints(main, brandBySlug),
      stats: aggregateWrestlerMatchStats(slice),
      statsMain: aggregateWrestlerMatchStats(main),
      belts: computeHybridBeltHoldBySlugForYmdRange(reigns, window.fromYmd, window.toYmd, nowMs) as Record<
        string,
        number
      >,
    };
  });
}

export function periodStatsFromWindows(
  windows: WindowAggregate[],
  slugKey: string,
  nameKey: string
): Record<string, WrestlerPeriodStats> {
  const out: Record<string, WrestlerPeriodStats> = {};
  for (const window of windows) {
    const points = mergeGetPointsForWrestler(window.points, slugKey, nameKey);
    const mainPoints = mergeGetPointsForWrestler(window.pointsMain, slugKey, nameKey);
    const stats = mergeGetMatchStatsForWrestler(window.stats, slugKey, nameKey);
    const mainStats = mergeGetMatchStatsForWrestler(window.statsMain, slugKey, nameKey);
    const belt = finite(points.beltPoints) + finite(mergeGetMonthlyBeltForWrestler(window.belts, slugKey, nameKey));
    const mainBelt =
      finite(mainPoints.beltPoints) + finite(mergeGetMonthlyBeltForWrestler(window.belts, slugKey, nameKey));
    const total = finite(points.rsPoints) + finite(points.plePoints) + belt;
    const mainTotal = finite(mainPoints.rsPoints) + finite(mainPoints.plePoints) + mainBelt;
    out[window.id] = {
      rsPoints: finite(points.rsPoints),
      plePoints: finite(points.plePoints),
      beltPoints: belt,
      totalPoints: total,
      mw: stats.mw,
      win: stats.win,
      loss: stats.loss,
      nc: stats.nc,
      dqw: stats.dqw,
      dql: stats.dql,
      hasNxtPoints: Math.abs(total - mainTotal) > 0.0001,
      hasNxtStats:
        stats.mw !== mainStats.mw ||
        stats.win !== mainStats.win ||
        stats.loss !== mainStats.loss ||
        stats.nc !== mainStats.nc ||
        stats.dqw !== mainStats.dqw ||
        stats.dql !== mainStats.dql,
    };
  }
  return out;
}

/** Events covering Last 90, Last 365, and a calendar year after 2026. */
export async function loadRollingPointWindows(
  db: Pick<SupabaseClient, "from">,
  brandBySlug: Record<string, string | null | undefined> | null | undefined,
  reigns: unknown[],
  nowMs = Date.now()
): Promise<WindowAggregate[]> {
  const fromYmd = extraPointWindows(nowMs).reduce(
    (earliest, window) => (window.fromYmd < earliest ? window.fromYmd : earliest),
    "9999-12-31"
  );
  const { data } = await db
    .from("events")
    .select("id, name, date, matches")
    .in("status", [...EVENT_STATUSES_FOR_SCORING])
    .gte("date", fromYmd)
    .order("date", { ascending: true })
    .limit(3000);
  return aggregateListPointWindows((data ?? []) as EventRow[], brandBySlug, reigns, nowMs);
}
