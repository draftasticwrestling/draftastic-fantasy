import Link from "next/link";
import { redirect } from "next/navigation";
import { unstable_noStore as noStore } from "next/cache";
import { WrestlerMatchStatsDisclaimer } from "@/app/components/WrestlerMatchStatsDisclaimer";
import { getServerAuth } from "@/lib/supabase/serverAuth";
import { getLeagueBySlug, getRostersForLeague, getEffectiveLeagueStartDate } from "@/lib/leagues";
import { eventCountsForLeagueMatchPoints } from "@/lib/leagueEventScoring";
import WrestlerList from "@/app/wrestlers/WrestlerList";
import { SalaryCapSpendSession } from "@/app/wrestlers/SalaryCapSpendSession";
import { aggregateWrestlerPoints } from "@/lib/scoring/aggregateWrestlerPoints.js";
import { aggregateWrestlerMatchStats } from "@/lib/scoring/aggregateWrestlerMatchStats.js";
import {
  BELT_REIGN_INFERENCE_EVENTS_FROM,
  computeEndOfMonthBeltPoints,
  computeHybridBeltHoldBySlugForCalendarYear,
  computeHybridPublicBeltHoldBySlug,
  computeWeeklyBeltHoldPointsAccumulated,
  filterEventsForBeltReignInference,
  firstLegacyCalendarMonthEndEligibleForLeagueStart,
  getCurrentChampionsBySlug,
  inferReignsFromEvents,
  mergeReigns,
} from "@/lib/scoring/endOfMonthBeltPoints.js";
import {
  mergeGetMatchStatsForWrestler,
  mergeGetMonthlyBeltForWrestler,
  mergeGetPointsForWrestler,
} from "@/lib/scoring/draftAliasListMerge";
import { normalizeWrestlerName } from "@/lib/scoring/parsers/participantParser.js";
import { classifyEventType, EVENT_TYPES } from "@/lib/scoring/parsers/eventClassifier.js";
import { getListPersonaFootnote, isHiddenCanonicalListSlug } from "@/lib/scoring/personaResolution.js";
import type { CurrentChampionFromChanges } from "@/lib/championshipCurrentFromChanges";
import { getCurrentChampionsFromChanges } from "@/lib/championshipCurrentFromChanges";
import { getCurrentChampionsFromChampionshipsTable } from "@/lib/championshipCurrentFromTable";
import { getBeltImageUrlForTitle } from "@/lib/championshipBeltOverlay";
import { normalizeChampionshipHistoryRow } from "@/lib/championshipHistoryNormalize";
import { resolveWrestlerChampionshipTitles, titleKeysCoveredByReignHistory } from "@/lib/wrestlerCurrentChampionships";
import {
  adjustRts2026LeagueAggregateBeltPoints,
  beltScoringLastMonthEndInclusive,
} from "@/lib/beltRts2026JulyDeferral";
import {
  beltScoringLastWeekEndSundayInclusive,
  firstEligibleWeekEndSundayForLeagueStart,
} from "@/lib/beltWeeklyHold";
import {
  leagueIncludesNxt,
  leagueUsesSalaryCap,
  leagueUsesWeeklyPstBeltHold,
  ROAD_TO_SUMMERSLAM_SEASON_SLUG,
} from "@/lib/leagueStructure";
import { getLeagueSalaryCapCostContext, resolveSalaryCapCostForLeague } from "@/lib/salaryCap";
import { isMainBrandWrestlerRosterForLeague } from "@/lib/wrestlerRosterFromBrand";
import { wrestlerRosterFromBrand } from "@/lib/wrestlerRosterFromBrand";
import { EVENT_STATUSES_FOR_SCORING, SCORING_EVENTS_FETCH_LIMIT } from "@/lib/eventsScoring";
import { brandByWrestlerSlugFromRows } from "@/lib/wrestlerBrandLookup";
import { recordEngagementEvent } from "@/lib/engagementEvents";
import { getWrestlerIdsLockedByPendingTrades } from "@/lib/leagueOwner";
import { buildSalaryCapRosterActionsConfig } from "@/lib/salaryCapRosterActionsPayload";
import type { SalaryCapRosterActionsConfig } from "@/lib/salaryCapRosterActionsTypes";
import { aggregateListPointWindows, periodStatsFromWindows } from "@/lib/wrestlerListPointWindows";
import { getActiveLeagueRosteredShare, type ActiveLeagueRosteredShare } from "@/lib/activeLeagueRosteredShare";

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

/** Match profile: all-time uses events from this date; high limit so we don't hit Supabase 1k default. */
const ALL_TIME_EVENTS_FROM = "2020-01-01";
const ALL_TIME_EVENTS_LIMIT = 3000;

/** Allow cached response per league for 5 minutes to reduce repeated heavy queries. */
export const revalidate = 300;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const league = await getLeagueBySlug(slug);
  const title = league
    ? `Free Agents — ${league.name} — Draftastic Fantasy`
    : "Free Agents — Draftastic Fantasy";
  return { title };
}

export default async function WrestlersFreeAgentsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams?: Promise<{ spendDrop?: string }>;
}) {
  const { slug } = await params;
  const sp = searchParams ? await searchParams : {};
  const spendDrop = typeof sp.spendDrop === "string" ? sp.spendDrop.trim() : "";
  if (spendDrop) noStore();
  const { supabase, user } = await getServerAuth();
  const league = await getLeagueBySlug(slug);
  if (!league) {
    redirect("/leagues");
  }
  if (user) {
    void recordEngagementEvent({
      eventName: "page.free_agents_view",
      userId: user.id,
      leagueId: league.id,
      seasonSlug: league.season_slug ?? null,
      path: `/leagues/${slug}/wrestlers/free-agents`,
    });
  }

  const startDate = getEffectiveLeagueStartDate(league);
  const isSalaryCapLeague = leagueUsesSalaryCap(league.league_type);
  const salaryCapCostContext = isSalaryCapLeague
    ? await getLeagueSalaryCapCostContext(supabase, league.id)
    : { frozenCostsByWrestlerId: {} as Record<string, number> };

  const emptyRosteredShare: ActiveLeagueRosteredShare = {
    percentByWrestlerId: {},
    countByWrestlerId: {},
    teamCount: 0,
  };
  const [wrestlersResult, rosters, { data: rawReigns }, currentFromTable, currentFromChanges, rosteredShare] =
    await Promise.all([
    (async () => {
      // Column is "Status" (capital S) in DB; avoid .or("status...") and select "Status" only
      const r = await supabase
        .from("wrestlers")
        .select(
          'id, name, gender, brand, image_url, dob, "Status", salary_cap_cost'
        )
        .order("name", { ascending: true });
      return r;
    })(),
    getRostersForLeague(league.id),
    supabase.from("championship_history").select("*"),
    getCurrentChampionsFromChampionshipsTable(supabase).catch((): Record<string, CurrentChampionFromChanges> => ({})),
    getCurrentChampionsFromChanges(supabase).catch((): Record<string, CurrentChampionFromChanges> => ({})),
    getActiveLeagueRosteredShare().catch(() => emptyRosteredShare),
  ]);

  const wrestlers = wrestlersResult.data ?? [];
  const brandBySlug = brandByWrestlerSlugFromRows(
    (wrestlers ?? []).map((w) => ({
      id: w.id,
      brand: (w as { brand?: string | null }).brand ?? null,
    }))
  );
  const error = wrestlersResult.error;
  const onRosterIds = new Set<string>();
  if (isSalaryCapLeague && user) {
    for (const e of rosters[user.id] ?? []) {
      onRosterIds.add(String(e.wrestler_id).toLowerCase());
    }
  } else {
    for (const entries of Object.values(rosters ?? {})) {
      for (const e of entries) {
        onRosterIds.add(String(e.wrestler_id).toLowerCase());
      }
    }
  }

  const [{ data: allEventsData }, { data: beltInferenceRows }] = await Promise.all([
    supabase
      .from("events")
      .select("id, name, date, matches")
      .in("status", [...EVENT_STATUSES_FOR_SCORING])
      .gte("date", ALL_TIME_EVENTS_FROM)
      .order("date", { ascending: true })
      .limit(ALL_TIME_EVENTS_LIMIT),
    supabase
      .from("events")
      .select("id, name, date, matches")
      .in("status", [...EVENT_STATUSES_FOR_SCORING])
      .gte("date", BELT_REIGN_INFERENCE_EVENTS_FROM)
      .order("date", { ascending: true })
      .limit(SCORING_EVENTS_FETCH_LIMIT),
  ]);
  const eventsAll = (allEventsData ?? []) as { id: string; name: string; date: string; matches?: object[] }[];
  const eventsSinceStart = eventsAll.filter(
    (e) => (e.date ?? "") >= startDate && eventCountsForLeagueMatchPoints(e, league.season_slug)
  );
  const events2025 = eventsAll.filter((e) => (e.date ?? "") >= "2025-01-01" && (e.date ?? "") <= "2025-12-31");
  const events2026 = eventsAll.filter((e) => (e.date ?? "") >= "2026-01-01" && (e.date ?? "") <= "2026-12-31");

  const tableReigns = (rawReigns ?? []).map((row) =>
    normalizeChampionshipHistoryRow(row as Record<string, unknown>)
  ) as ChampionshipReign[];
  const inferredReigns = inferReignsFromEvents(
    filterEventsForBeltReignInference(
      (beltInferenceRows ?? []) as Parameters<typeof inferReignsFromEvents>[0],
      league.end_date
    ) as Parameters<typeof inferReignsFromEvents>[0]
  );
  const reigns = mergeReigns(tableReigns, inferredReigns) as ChampionshipReign[];

  const pointsBySlug = aggregateWrestlerPoints(eventsSinceStart, brandBySlug);
  const isNxtEventType = (eventType: string) =>
    eventType === EVENT_TYPES.NXT || eventType.startsWith("nxt-");
  const mainRosterOnlyEventsSinceStart = eventsSinceStart.filter((e) => {
    const t = classifyEventType(e.name ?? "", e.id ?? "");
    return !isNxtEventType(t);
  });
  const pointsBySlugMainRosterOnly = aggregateWrestlerPoints(mainRosterOnlyEventsSinceStart, brandBySlug);
  const points2025BySlug = aggregateWrestlerPoints(events2025, brandBySlug);
  const points2026BySlug = aggregateWrestlerPoints(events2026, brandBySlug);
  const pointsAllTimeBySlug = aggregateWrestlerPoints(eventsAll, brandBySlug);
  const matchStatsBySlug = aggregateWrestlerMatchStats(eventsSinceStart);
  const matchStats2025BySlug = aggregateWrestlerMatchStats(events2025);
  const matchStats2026BySlug = aggregateWrestlerMatchStats(events2026);
  const matchStatsAllTimeBySlug = aggregateWrestlerMatchStats(eventsAll);
  const todayYmd = new Date().toISOString().slice(0, 10);
  const beltLastMonthEnd = beltScoringLastMonthEndInclusive(league.end_date);
  const isRtsWeekly = leagueUsesWeeklyPstBeltHold(league.season_slug, league.league_type);
  let endOfMonthBeltPoints: Record<string, number>;
  if (isRtsWeekly) {
    const firstW = firstEligibleWeekEndSundayForLeagueStart(startDate);
    const lastW = beltScoringLastWeekEndSundayInclusive(league.end_date);
    endOfMonthBeltPoints = computeWeeklyBeltHoldPointsAccumulated(reigns, firstW, lastW);
  } else {
    const firstM = firstLegacyCalendarMonthEndEligibleForLeagueStart(startDate);
    endOfMonthBeltPoints = computeEndOfMonthBeltPoints(reigns, firstM, beltLastMonthEnd);
    endOfMonthBeltPoints = adjustRts2026LeagueAggregateBeltPoints(
      endOfMonthBeltPoints,
      reigns,
      firstM,
      league.end_date,
      todayYmd
    );
  }
  const endOfMonthBeltPointsAllTime = computeHybridPublicBeltHoldBySlug(reigns);
  const endOfMonthBeltPoints2025 = computeHybridBeltHoldBySlugForCalendarYear(reigns, 2025);
  const endOfMonthBeltPoints2026 = computeHybridBeltHoldBySlugForCalendarYear(reigns, 2026);
  const rollingWindows = aggregateListPointWindows(eventsAll, brandBySlug, reigns);
  const currentChampionsBySlug = getCurrentChampionsBySlug(reigns);

  const poolOpts = { includeNxt: leagueIncludesNxt(league) };
  const wrestlersFiltered = (wrestlers ?? [])
    .filter((w) => !isHiddenCanonicalListSlug(w.id) && !onRosterIds.has(String(w.id).toLowerCase()))
    .filter((w) => isMainBrandWrestlerRosterForLeague(w.brand, poolOpts));
  const enforceNxtPendingOnlyForRts = league.season_slug === ROAD_TO_SUMMERSLAM_SEASON_SLUG;
  const showNxtPointMarkers = !leagueIncludesNxt(league);
  const rows = wrestlersFiltered.map((w) => {
    const slugKey = w.id;
    const nameKey = w.name ? normalizeWrestlerName(w.name) : "";
    // Use slugKey (stable id/slug) first so points match when display name changed (e.g. Natalya → Nattie, slug still natalya)
    const pointsAll = mergeGetPointsForWrestler(pointsBySlug, slugKey, nameKey);
    const pointsMainOnly = mergeGetPointsForWrestler(pointsBySlugMainRosterOnly, slugKey, nameKey);
    const isNxtRoster = wrestlerRosterFromBrand(w.brand ?? null) === "NXT";
    const useMainOnlyForDisplay = enforceNxtPendingOnlyForRts && isNxtRoster;
    const points = useMainOnlyForDisplay ? pointsMainOnly : pointsAll;
    const extraBelt = mergeGetMonthlyBeltForWrestler(endOfMonthBeltPoints, slugKey, nameKey);
    const beltPoints = points.beltPoints + extraBelt;
    const beltPointsAll = pointsAll.beltPoints + extraBelt;
    const totalPoints = points.rsPoints + points.plePoints + beltPoints;
    const totalPointsAll = pointsAll.rsPoints + pointsAll.plePoints + beltPointsAll;
    const nxtPointsPending = useMainOnlyForDisplay ? Math.max(0, totalPointsAll - totalPoints) : 0;
    const matchStats = mergeGetMatchStatsForWrestler(matchStatsBySlug, slugKey, nameKey);

    const points2025 = mergeGetPointsForWrestler(points2025BySlug, slugKey, nameKey);
    const points2026 = mergeGetPointsForWrestler(points2026BySlug, slugKey, nameKey);
    const pointsAllTime = mergeGetPointsForWrestler(pointsAllTimeBySlug, slugKey, nameKey);
    const matchStats2025 = mergeGetMatchStatsForWrestler(matchStats2025BySlug, slugKey, nameKey);
    const matchStats2026 = mergeGetMatchStatsForWrestler(matchStats2026BySlug, slugKey, nameKey);
    const matchStatsAllTime = mergeGetMatchStatsForWrestler(matchStatsAllTimeBySlug, slugKey, nameKey);
    const extraBeltAllTime = mergeGetMonthlyBeltForWrestler(endOfMonthBeltPointsAllTime, slugKey, nameKey);
    const extraBelt2025 = mergeGetMonthlyBeltForWrestler(endOfMonthBeltPoints2025, slugKey, nameKey);
    const extraBelt2026 = mergeGetMonthlyBeltForWrestler(endOfMonthBeltPoints2026, slugKey, nameKey);
    const beltPointsAllTime = pointsAllTime.beltPoints + extraBeltAllTime;
    const totalPointsAllTime = pointsAllTime.rsPoints + pointsAllTime.plePoints + beltPointsAllTime;
    const beltPoints2025 = points2025.beltPoints + extraBelt2025;
    const beltPoints2026 = points2026.beltPoints + extraBelt2026;
    const totalPoints2025Row = points2025.rsPoints + points2025.plePoints + beltPoints2025;
    const totalPoints2026Row = points2026.rsPoints + points2026.plePoints + beltPoints2026;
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
      image_url: (w as { image_url?: string }).image_url ?? null,
      dob: (w as { dob?: string }).dob ?? null,
      rsPoints: points.rsPoints,
      plePoints: points.plePoints,
      beltPoints,
      totalPoints,
      nxtPointsPending,
      nxtRtsLeaguePoints: useMainOnlyForDisplay,
      rsPoints2025: points2025.rsPoints,
      plePoints2025: points2025.plePoints,
      beltPoints2025,
      totalPoints2025: totalPoints2025Row,
      rsPoints2026: points2026.rsPoints,
      plePoints2026: points2026.plePoints,
      beltPoints2026,
      totalPoints2026: totalPoints2026Row,
      rsPointsAllTime: pointsAllTime.rsPoints,
      plePointsAllTime: pointsAllTime.plePoints,
      beltPointsAllTime,
      totalPointsAllTime,
      mw: matchStats.mw,
      win: matchStats.win,
      loss: matchStats.loss,
      nc: matchStats.nc,
      dqw: matchStats.dqw,
      dql: matchStats.dql,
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
      personaDisplay: getListPersonaFootnote(w.id) ?? null,
      status: (raw.Status ?? raw.status) != null ? String(raw.Status ?? raw.status) : null,
      currentChampionship: titles.length > 0 ? titles.join(", ") : null,
      championBeltImageUrl: primaryTitle ? getBeltImageUrlForTitle(primaryTitle, w.gender) : null,
      salary_cap_cost: isSalaryCapLeague
        ? resolveSalaryCapCostForLeague(w.id, w.brand, salaryCapCostContext.frozenCostsByWrestlerId)
        : null,
      rosteredPercent: rosteredShare.teamCount > 0 ? (rosteredShare.percentByWrestlerId[w.id] ?? 0) : null,
      rosteredTeamCount: rosteredShare.countByWrestlerId[w.id] ?? 0,
      periodStats: periodStatsFromWindows(rollingWindows, slugKey, nameKey),
    };
  });

  let salaryCapRosterActions: SalaryCapRosterActionsConfig | undefined;
  if (isSalaryCapLeague && user) {
    const myRosterIds = (rosters[user.id] ?? []).map((e) => e.wrestler_id);
    let tradeLockedWrestlerIds: string[] = [];
    try {
      tradeLockedWrestlerIds = await getWrestlerIdsLockedByPendingTrades(league.id, user.id);
    } catch {
      tradeLockedWrestlerIds = [];
    }
    salaryCapRosterActions = await buildSalaryCapRosterActionsConfig(
      supabase,
      league,
      user.id,
      myRosterIds,
      (wrestlers ?? []).map((w) => ({
        id: w.id,
        name: (w as { name?: string | null }).name ?? null,
        salary_cap_cost: (w as { salary_cap_cost?: unknown }).salary_cap_cost,
      })),
      tradeLockedWrestlerIds
    );
    if (spendDrop && !salaryCapRosterActions.myRosterIds.includes(spendDrop)) {
      redirect(`/leagues/${slug}/wrestlers/free-agents`);
    }
  }

  return (
    <main className="app-page league-wrestlers-page" style={{ maxWidth: 1200, margin: "0 auto" }}>
      <nav
        aria-label="Wrestlers view"
        style={{
          display: "inline-flex",
          border: "1px solid var(--color-border)",
          borderRadius: 8,
          overflow: "hidden",
          marginBottom: 12,
        }}
      >
        <Link
          href={`/leagues/${slug}/wrestlers/league-leaders`}
          style={{
            padding: "8px 12px",
            textDecoration: "none",
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            color: "var(--color-text)",
            background: "var(--color-bg-surface)",
          }}
        >
          League Leaders
        </Link>
        <Link
          href={`/leagues/${slug}/wrestlers/free-agents`}
          style={{
            padding: "8px 12px",
            textDecoration: "none",
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: "0.04em",
            textTransform: "uppercase",
            color: "#fff",
            background: "#111",
            borderLeft: "1px solid var(--color-border)",
          }}
        >
          Free Agents
        </Link>
      </nav>
      <h1 style={{ fontSize: "1.5rem", marginBottom: 8 }}>
        {spendDrop && isSalaryCapLeague ? "Spend the drop" : "Free Agents"}
      </h1>
      <p style={{ color: "var(--color-text-muted)", marginBottom: 16, fontSize: 13 }}>
        {spendDrop && isSalaryCapLeague
          ? "Pick free agents to sign with the money from this drop. The amount left updates as you add them. Nothing changes until you submit and confirm."
          : isSalaryCapLeague
          ? "Wrestlers not on your faction. Another faction can roster the same wrestler. + Add opens the add screen so you can drop someone if you need to, then confirm."
          : "Wrestlers not on any faction in this league. + Add opens the add screen so you can drop someone if you need to, then confirm."}
      </p>
      {showNxtPointMarkers && enforceNxtPendingOnlyForRts && (
        <p style={{ color: "#8a6d00", marginBottom: 16, fontSize: 13 }}>
          (<strong>*</strong>) next to points means NXT event and belt points are included and some or all will not factor into
          league points.
        </p>
      )}
      <WrestlerMatchStatsDisclaimer style={{ marginBottom: 24 }} />

      {error && (
        <p style={{ color: "var(--color-red)", marginBottom: 16 }}>
          Error loading wrestlers: {error.message}
        </p>
      )}

      {rows.length === 0 && !error && (
        <p style={{ color: "var(--color-text-muted)" }}>
          No free agents. Every wrestler in the pool is already on a faction in this league.
        </p>
      )}

      {rows.length > 0 && spendDrop && isSalaryCapLeague && salaryCapRosterActions ? (
        <SalaryCapSpendSession leagueSlug={slug} dropId={spendDrop} config={salaryCapRosterActions}>
          <WrestlerList
            wrestlers={rows}
            defaultSortColumn="totalPoints"
            defaultSortDir="desc"
            defaultPointsPeriod="2026"
            leagueSlug={slug}
            wrestlerProfileFrom="free-agents"
            enableViewToggle
            rtsNxtPointsFootnote={enforceNxtPendingOnlyForRts && showNxtPointMarkers}
            includeNxtInDefaultRosterFilter
            showSalaryCapCost
            showRosteredPercent={rosteredShare.teamCount > 0}
            rosteredTeamTotal={rosteredShare.teamCount}
            showNxtPointMarkers={showNxtPointMarkers}
            salaryCapRosterActions={salaryCapRosterActions}
            showMobileMatchRecord
          />
        </SalaryCapSpendSession>
      ) : rows.length > 0 ? (
        <WrestlerList
          wrestlers={rows}
          defaultSortColumn="totalPoints"
          defaultSortDir="desc"
          defaultPointsPeriod={isSalaryCapLeague ? "2026" : "allTime"}
          leagueSlug={slug}
          wrestlerProfileFrom="free-agents"
          enableViewToggle
          rtsNxtPointsFootnote={enforceNxtPendingOnlyForRts && showNxtPointMarkers}
          includeNxtInDefaultRosterFilter={isSalaryCapLeague || leagueIncludesNxt(league)}
          showSalaryCapCost={isSalaryCapLeague}
          showRosteredPercent={rosteredShare.teamCount > 0}
          rosteredTeamTotal={rosteredShare.teamCount}
          showNxtPointMarkers={showNxtPointMarkers}
          salaryCapRosterActions={salaryCapRosterActions}
          showMobileMatchRecord
        />
      ) : spendDrop && isSalaryCapLeague && salaryCapRosterActions ? (
        <SalaryCapSpendSession leagueSlug={slug} dropId={spendDrop} config={salaryCapRosterActions}>
          <p style={{ color: "var(--color-text-muted)" }}>No free agents to spend this on.</p>
        </SalaryCapSpendSession>
      ) : null}
    </main>
  );
}
