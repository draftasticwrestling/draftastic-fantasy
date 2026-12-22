import type { WrestlerRow } from "@/app/wrestlers/WrestlerList";
import { getBeltImageUrlForTitle } from "@/lib/championshipBeltOverlay";
import { getCurrentChampionsFromChanges } from "@/lib/championshipCurrentFromChanges";
import type { CurrentChampionFromChanges } from "@/lib/championshipCurrentFromChanges";
import { getCurrentChampionsFromChampionshipsTable } from "@/lib/championshipCurrentFromTable";
import { normalizeChampionshipHistoryRow } from "@/lib/championshipHistoryNormalize";
import { resolveWrestlerChampionshipTitles, titleKeysCoveredByReignHistory } from "@/lib/wrestlerCurrentChampionships";
import {
  allTimeLeadersStylePointBreakdown,
  loadLeagueLeadersAllTimeScoringBundle,
} from "@/lib/leagueLeadersAllTimeScoring";
import {
  mergeGetMatchStatsForWrestler,
  mergeGetMonthlyBeltForWrestler,
  mergeGetPointsForWrestler,
} from "@/lib/scoring/draftAliasListMerge";
import {
  BELT_REIGN_INFERENCE_EVENTS_FROM,
  computeHybridBeltHoldBySlugForCalendarYear,
  filterEventsForBeltReignInference,
  getCurrentChampionsBySlug,
  inferReignsFromEvents,
  mergeReigns,
} from "@/lib/scoring/endOfMonthBeltPoints.js";
import { getListPersonaFootnote, isHiddenCanonicalListSlug } from "@/lib/scoring/personaResolution.js";
import { normalizeWrestlerName } from "@/lib/scoring/parsers/participantParser.js";
import { EVENT_STATUSES_FOR_SCORING, SCORING_EVENTS_FETCH_LIMIT } from "@/lib/eventsScoring";
import { recordSiteIssueSafely } from "@/lib/siteIssues";
import { supabase } from "@/lib/supabase";
import { brandByWrestlerSlugFromRows } from "@/lib/wrestlerBrandLookup";
import { getActiveLeagueRosteredShare, type ActiveLeagueRosteredShare } from "@/lib/activeLeagueRosteredShare";
import { loadRollingPointWindows, periodStatsFromWindows } from "@/lib/wrestlerListPointWindows";
import {
  isWrestlerStatsCachePointColumnsSane,
  isWrestlerStatsCacheUsable,
  loadWrestlerStatsCacheMaps,
} from "@/lib/wrestlerStatsCache";

type PublicWrestlerDbRow = {
  id: string;
  name: string | null;
  gender: string | null;
  brand: string | null;
  image_url: string | null;
  dob: string | null;
  Status?: string | null;
};

type ChampionshipReign = {
  champion_slug?: string | null;
  champion_id?: string | null;
  champion?: string | null;
  champion_name?: string | null;
  title?: string | null;
  title_name?: string | null;
  won_date?: string | null;
  start_date?: string | null;
  lost_date?: string | null;
  end_date?: string | null;
};

export type PublicWrestlerStatisticsResult = {
  rows: WrestlerRow[];
  rosteredTeamTotal: number;
  error: string | null;
  computeFailed: boolean;
};

function toPointsMap(
  map: Map<string, { rs_points: number; ple_points: number; belt_points: number }>
): Record<string, { rsPoints: number; plePoints: number; beltPoints: number }> {
  return Object.fromEntries(
    [...map.entries()].map(([k, v]) => [
      k,
      { rsPoints: Number(v.rs_points ?? 0), plePoints: Number(v.ple_points ?? 0), beltPoints: Number(v.belt_points ?? 0) },
    ])
  );
}

function toMatchStatsMap(
  map: Map<string, { mw: number; win: number; loss: number; nc: number; dqw: number; dql: number }>
): Record<string, { mw: number; win: number; loss: number; nc: number; dqw: number; dql: number }> {
  return Object.fromEntries(
    [...map.entries()].map(([k, v]) => [
      k,
      {
        mw: Number(v.mw ?? 0),
        win: Number(v.win ?? 0),
        loss: Number(v.loss ?? 0),
        nc: Number(v.nc ?? 0),
        dqw: Number(v.dqw ?? 0),
        dql: Number(v.dql ?? 0),
      },
    ])
  );
}

function nxtDiff(allTotal: number, mainTotal: number): boolean {
  return Math.abs(allTotal - mainTotal) > 0.0001;
}

function statsDiffer(
  a: { mw: number; win: number; loss: number; nc: number; dqw: number; dql: number },
  b: { mw: number; win: number; loss: number; nc: number; dqw: number; dql: number }
): boolean {
  return a.mw !== b.mw || a.win !== b.win || a.loss !== b.loss || a.nc !== b.nc || a.dqw !== b.dqw || a.dql !== b.dql;
}

/**
 * Site-wide wrestler stats for the public Statistics page.
 * Uses the same all-time / calendar-year scoring as League Leaders, without league start dates or faction ownership.
 */
export async function loadPublicWrestlerStatistics(): Promise<PublicWrestlerStatisticsResult> {
  const emptyShare: ActiveLeagueRosteredShare = {
    percentByWrestlerId: {},
    countByWrestlerId: {},
    teamCount: 0,
  };

  try {
    const [wrestlersResult, { data: rawReigns }, currentFromTable, currentFromChanges, rosteredShare] =
      await Promise.all([
        supabase
          .from("wrestlers")
          .select('id, name, gender, brand, image_url, dob, "Status"')
          .order("name", { ascending: true }),
        supabase.from("championship_history").select("*"),
        getCurrentChampionsFromChampionshipsTable(supabase).catch(
          (): Record<string, CurrentChampionFromChanges> => ({})
        ),
        getCurrentChampionsFromChanges(supabase).catch((): Record<string, CurrentChampionFromChanges> => ({})),
        getActiveLeagueRosteredShare().catch(() => emptyShare),
      ]);

    const wrestlers = (wrestlersResult.data ?? []) as PublicWrestlerDbRow[];
    const wrestlersFiltered = wrestlers.filter((w) => !isHiddenCanonicalListSlug(w.id));
    const brandBySlug = brandByWrestlerSlugFromRows(
      wrestlers.map((w) => ({ id: w.id, brand: w.brand ?? null }))
    );

    const statsCacheMaps = await loadWrestlerStatsCacheMaps(supabase);
    const cacheUsable = Boolean(
      statsCacheMaps &&
        isWrestlerStatsCacheUsable(
          statsCacheMaps,
          wrestlersFiltered.map((w) => String(w.id))
        )
    );
    const cachePointsSane = Boolean(statsCacheMaps && isWrestlerStatsCachePointColumnsSane(statsCacheMaps));
    const trustLeadersCache = cacheUsable && cachePointsSane;
    if (cacheUsable && statsCacheMaps && !cachePointsSane) {
      console.warn(
        "[public-statistics] wrestler_stats_cache failed point-column sanity (high belt, no R/S+PLE); using live bundle"
      );
    }

    let liveLeadersBundle: Awaited<ReturnType<typeof loadLeagueLeadersAllTimeScoringBundle>> | null = null;
    if (!trustLeadersCache) {
      liveLeadersBundle = await loadLeagueLeadersAllTimeScoringBundle(supabase);
    }

    const { data: beltInferenceRows } = await supabase
      .from("events")
      .select("id, name, date, matches")
      .in("status", [...EVENT_STATUSES_FOR_SCORING])
      .gte("date", BELT_REIGN_INFERENCE_EVENTS_FROM)
      .order("date", { ascending: true })
      .limit(SCORING_EVENTS_FETCH_LIMIT);

    const tableReigns = (rawReigns ?? []).map((row) =>
      normalizeChampionshipHistoryRow(row as Record<string, unknown>)
    ) as ChampionshipReign[];
    let reigns: ChampionshipReign[];
    try {
      const inferredReigns = inferReignsFromEvents(
        filterEventsForBeltReignInference(
          (beltInferenceRows ?? []) as Parameters<typeof inferReignsFromEvents>[0],
          undefined
        ) as Parameters<typeof inferReignsFromEvents>[0]
      );
      reigns = mergeReigns(tableReigns, inferredReigns) as ChampionshipReign[];
    } catch {
      reigns = tableReigns;
    }

    const pointsAllTimeFromCache =
      trustLeadersCache && statsCacheMaps ? toPointsMap(statsCacheMaps.all_time) : null;
    const points2025BySlug =
      trustLeadersCache && statsCacheMaps
        ? toPointsMap(statsCacheMaps["2025"])
        : liveLeadersBundle!.points2025BySlug;
    const points2026BySlug =
      trustLeadersCache && statsCacheMaps
        ? toPointsMap(statsCacheMaps["2026"])
        : liveLeadersBundle!.points2026BySlug;
    const points2025MainOnlyBySlug = trustLeadersCache
      ? points2025BySlug
      : liveLeadersBundle!.points2025MainOnlyBySlug;
    const points2026MainOnlyBySlug = trustLeadersCache
      ? points2026BySlug
      : liveLeadersBundle!.points2026MainOnlyBySlug;

    const matchStats2025BySlug =
      trustLeadersCache && statsCacheMaps
        ? toMatchStatsMap(statsCacheMaps["2025"])
        : liveLeadersBundle!.matchStats2025BySlug;
    const matchStats2025MainOnlyBySlug = trustLeadersCache
      ? matchStats2025BySlug
      : liveLeadersBundle!.matchStats2025MainOnlyBySlug;
    const matchStats2026BySlug =
      trustLeadersCache && statsCacheMaps
        ? toMatchStatsMap(statsCacheMaps["2026"])
        : liveLeadersBundle!.matchStats2026BySlug;
    const matchStats2026MainOnlyBySlug = trustLeadersCache
      ? matchStats2026BySlug
      : liveLeadersBundle!.matchStats2026MainOnlyBySlug;
    const matchStatsAllTimeBySlug =
      trustLeadersCache && statsCacheMaps
        ? toMatchStatsMap(statsCacheMaps.all_time)
        : liveLeadersBundle!.matchStatsAllTimeBySlug;
    const matchStatsAllTimeMainOnlyBySlug = trustLeadersCache
      ? matchStatsAllTimeBySlug
      : liveLeadersBundle!.matchStatsAllTimeMainOnlyBySlug;

    const endOfMonthBeltPoints2025 = computeHybridBeltHoldBySlugForCalendarYear(reigns, 2025);
    const endOfMonthBeltPoints2026 = computeHybridBeltHoldBySlugForCalendarYear(reigns, 2026);
    const rollingWindows = liveLeadersBundle
      ? liveLeadersBundle.rollingWindows
      : await loadRollingPointWindows(supabase, brandBySlug, reigns).catch(() => []);
    const currentChampionsBySlug = getCurrentChampionsBySlug(reigns);

    const rows: WrestlerRow[] = wrestlersFiltered.map((w) => {
      const slugKey = w.id;
      const nameKey = w.name ? normalizeWrestlerName(w.name) : "";
      const points2025 = mergeGetPointsForWrestler(points2025BySlug, slugKey, nameKey);
      const points2025MainOnly = mergeGetPointsForWrestler(points2025MainOnlyBySlug, slugKey, nameKey);
      const points2026 = mergeGetPointsForWrestler(points2026BySlug, slugKey, nameKey);
      const points2026MainOnly = mergeGetPointsForWrestler(points2026MainOnlyBySlug, slugKey, nameKey);
      const matchStats2025 = mergeGetMatchStatsForWrestler(matchStats2025BySlug, slugKey, nameKey);
      const matchStats2025MainOnly = mergeGetMatchStatsForWrestler(matchStats2025MainOnlyBySlug, slugKey, nameKey);
      const matchStats2026 = mergeGetMatchStatsForWrestler(matchStats2026BySlug, slugKey, nameKey);
      const matchStats2026MainOnly = mergeGetMatchStatsForWrestler(matchStats2026MainOnlyBySlug, slugKey, nameKey);
      const matchStatsAllTime = mergeGetMatchStatsForWrestler(matchStatsAllTimeBySlug, slugKey, nameKey);
      const matchStatsAllTimeMainOnly = mergeGetMatchStatsForWrestler(
        matchStatsAllTimeMainOnlyBySlug,
        slugKey,
        nameKey
      );
      const allTimeParts =
        trustLeadersCache && pointsAllTimeFromCache
          ? (() => {
              const p = mergeGetPointsForWrestler(pointsAllTimeFromCache, slugKey, nameKey);
              return {
                rs: p.rsPoints,
                ple: p.plePoints,
                beltCombined: p.beltPoints,
                total: p.rsPoints + p.plePoints + p.beltPoints,
              };
            })()
          : allTimeLeadersStylePointBreakdown(
              liveLeadersBundle!.pointsAllTimeBySlug,
              liveLeadersBundle!.endOfMonthBeltPointsAllTime,
              slugKey,
              nameKey
            );
      const allTimeMainOnlyParts = trustLeadersCache
        ? allTimeParts
        : allTimeLeadersStylePointBreakdown(
            liveLeadersBundle!.pointsAllTimeMainOnlyBySlug,
            liveLeadersBundle!.endOfMonthBeltPointsAllTime,
            slugKey,
            nameKey
          );
      const extraBelt2025 = mergeGetMonthlyBeltForWrestler(endOfMonthBeltPoints2025, slugKey, nameKey);
      const extraBelt2026 = mergeGetMonthlyBeltForWrestler(endOfMonthBeltPoints2026, slugKey, nameKey);
      const beltPoints2025 = trustLeadersCache ? points2025.beltPoints : points2025.beltPoints + extraBelt2025;
      const beltPoints2026 = trustLeadersCache ? points2026.beltPoints : points2026.beltPoints + extraBelt2026;
      const totalPoints2025Row = points2025.rsPoints + points2025.plePoints + beltPoints2025;
      const totalPoints2025MainOnly =
        points2025MainOnly.rsPoints +
        points2025MainOnly.plePoints +
        (trustLeadersCache ? points2025MainOnly.beltPoints : points2025MainOnly.beltPoints + extraBelt2025);
      const totalPoints2026Row = points2026.rsPoints + points2026.plePoints + beltPoints2026;
      const totalPoints2026MainOnly =
        points2026MainOnly.rsPoints +
        points2026MainOnly.plePoints +
        (trustLeadersCache ? points2026MainOnly.beltPoints : points2026MainOnly.beltPoints + extraBelt2026);
      const titles = resolveWrestlerChampionshipTitles(
        { id: w.id, name: w.name ?? "" },
        currentChampionsBySlug,
        currentFromTable,
        currentFromChanges,
        titleKeysCoveredByReignHistory(reigns)
      );
      const primaryTitle = titles[0] ?? null;
      const raw = w as Record<string, unknown>;
      return {
        id: w.id,
        name: w.name ?? null,
        gender: w.gender ?? null,
        brand: w.brand ?? null,
        image_url: w.image_url ?? null,
        dob: w.dob ?? null,
        rsPoints: allTimeParts.rs,
        plePoints: allTimeParts.ple,
        beltPoints: allTimeParts.beltCombined,
        totalPoints: allTimeParts.total,
        rsPoints2025: points2025.rsPoints,
        plePoints2025: points2025.plePoints,
        beltPoints2025,
        totalPoints2025: totalPoints2025Row,
        rsPoints2026: points2026.rsPoints,
        plePoints2026: points2026.plePoints,
        beltPoints2026,
        totalPoints2026: totalPoints2026Row,
        rsPointsAllTime: allTimeParts.rs,
        plePointsAllTime: allTimeParts.ple,
        beltPointsAllTime: allTimeParts.beltCombined,
        totalPointsAllTime: allTimeParts.total,
        mw: matchStatsAllTime.mw,
        win: matchStatsAllTime.win,
        loss: matchStatsAllTime.loss,
        nc: matchStatsAllTime.nc,
        dqw: matchStatsAllTime.dqw,
        dql: matchStatsAllTime.dql,
        mw2025: matchStats2025.mw,
        win2025: matchStats2025.win,
        loss2025: matchStats2025.loss,
        nc2025: matchStats2025.nc,
        dqw2025: matchStats2025.dqw,
        dql2025: matchStats2025.dql,
        mw2026: matchStats2026.mw,
        win2026: matchStats2026.win,
        loss2026: matchStats2026.loss,
        nc2026: matchStats2026.nc,
        dqw2026: matchStats2026.dqw,
        dql2026: matchStats2026.dql,
        mwAllTime: matchStatsAllTime.mw,
        winAllTime: matchStatsAllTime.win,
        lossAllTime: matchStatsAllTime.loss,
        ncAllTime: matchStatsAllTime.nc,
        dqwAllTime: matchStatsAllTime.dqw,
        dqlAllTime: matchStatsAllTime.dql,
        hasNxtPointsSinceStart: nxtDiff(allTimeParts.total, allTimeMainOnlyParts.total),
        hasNxtPoints2025: nxtDiff(totalPoints2025Row, totalPoints2025MainOnly),
        hasNxtPoints2026: nxtDiff(totalPoints2026Row, totalPoints2026MainOnly),
        hasNxtPointsAllTime: nxtDiff(allTimeParts.total, allTimeMainOnlyParts.total),
        periodStats: periodStatsFromWindows(rollingWindows, slugKey, nameKey),
        hasNxtStatsSinceStart: statsDiffer(matchStatsAllTime, matchStatsAllTimeMainOnly),
        hasNxtStats2025: statsDiffer(matchStats2025, matchStats2025MainOnly),
        hasNxtStats2026: statsDiffer(matchStats2026, matchStats2026MainOnly),
        hasNxtStatsAllTime: statsDiffer(matchStatsAllTime, matchStatsAllTimeMainOnly),
        personaDisplay: getListPersonaFootnote(w.id) ?? null,
        status: (raw.Status ?? raw.status) != null ? String(raw.Status ?? raw.status) : null,
        currentChampionship: titles.length > 0 ? titles.join(", ") : null,
        championBeltImageUrl: primaryTitle ? getBeltImageUrlForTitle(primaryTitle, w.gender) : null,
        rosteredPercent: rosteredShare.teamCount > 0 ? (rosteredShare.percentByWrestlerId[w.id] ?? 0) : null,
        rosteredTeamCount: rosteredShare.countByWrestlerId[w.id] ?? 0,
      };
    });

    return {
      rows,
      rosteredTeamTotal: rosteredShare.teamCount,
      error: wrestlersResult.error ? wrestlersResult.error.message ?? "Unknown error" : null,
      computeFailed: false,
    };
  } catch (err) {
    console.error("[public-statistics] aggregation failed", err);
    void recordSiteIssueSafely({
      path: "/statistics",
      kind: "section_failed",
      section: "Public statistics",
      message: err instanceof Error ? err.message : "Public statistics failed to load.",
    });
    return { rows: [], rosteredTeamTotal: 0, error: null, computeFailed: true };
  }
}
