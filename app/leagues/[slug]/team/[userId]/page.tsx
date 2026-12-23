import Image from "next/image";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getServerAuth } from "@/lib/supabase/serverAuth";
import { getIsSiteAdmin } from "@/lib/auth/siteAdmin";
import {
  getLeagueBySlug,
  getLeagueMembers,
  getLeagueMembersWithAdminFallback,
  getLeagueMemberForUserAdmin,
  getRostersForLeague,
  getRostersForLeagueAdmin,
  getRostersForLeagueForWeek,
  getEffectiveLeagueStartDate,
} from "@/lib/leagues";
import {
  getLeagueWeeklyMatchups,
  getPointsByOwnerForLeagueWithBonuses,
  getScheduledMatchupsForWeek,
  getXpSeededMemberUserIds,
} from "@/lib/leagueMatchups";
import { getCurrentFantasyWeekStartForLeague, getWeeksInRange } from "@/lib/fantasyWeekBounds";
import { leagueUsesMultipliers } from "@/lib/multiplierLeague";
import { loadMultiplierWeekUi, type MultiplierWeekUi } from "../../matchups/MultiplierLeagueWeekSection";
import { MultiplierPickProvider, MultiplierPickStatus } from "../../matchups/MultiplierPickControls";
import { getTradeProposalsForLeague, getWrestlerIdsLockedByPendingTrades } from "@/lib/leagueOwner";
import { formatRecipientRosterCutsLine } from "@/lib/tradeDisplay";
import {
  getRosterRulesForLeague,
  leagueIncludesNxt,
  leagueUsesSalaryCap,
  leagueUsesWeeklyPstBeltHold,
  SALARY_CAP_MAX_ROSTER_SIZE,
} from "@/lib/leagueStructure";
import { eventCountsForLeagueMatchPoints } from "@/lib/leagueEventScoring";
import {
  getSalaryCapLeagueMeta,
  getSalaryCapSpentForUser,
} from "@/lib/salaryCap";
import {
  getLeagueFrozenSalaryCostsForRoster,
  resolveSalaryCapCostForLeaguePool,
  resolveSalaryCapCostForRosterWrestler,
} from "@/lib/salaryCapRosterCosts";
import { AddFreeAgentTransaction } from "../AddFreeAgentTransaction";
import { ProposeTradeTransaction } from "../ProposeTradeTransaction";
import { getSalaryCapWeeklyFaBudgetStatus } from "@/lib/salaryCapWeeklyLimits";
import { ProposeReleaseForm } from "../ProposeReleaseForm";
import { LeagueFreeAgentPicker } from "../LeagueFreeAgentPicker";
import { SalaryCapFreeAgentPicker } from "../SalaryCapFreeAgentPicker";
import { SalaryCapWeeklyFaBudget } from "../SalaryCapWeeklyFaBudget";
import { TradeProposalRespond } from "../TradeProposalRespond";
import { CancelTradeButton } from "../CancelTradeButton";
import { RosterCardGrid } from "../RosterCardGrid";
import type { WrestlerRow } from "@/app/wrestlers/WrestlerList";
import { aggregateWrestlerPoints, getPointsForWrestler } from "@/lib/scoring/aggregateWrestlerPoints.js";
import { aggregateWrestlerMatchStats, getMatchStatsForWrestler } from "@/lib/scoring/aggregateWrestlerMatchStats.js";
import {
  computeEndOfMonthBeltPoints,
  computeWeeklyBeltHoldPointsAccumulated,
  filterEventsForBeltReignInference,
  firstLegacyCalendarMonthEndEligibleForLeagueStart,
  getCurrentChampionsBySlug,
  getMonthlyBeltForWrestler,
  inferReignsFromEvents,
  mergeReigns,
} from "@/lib/scoring/endOfMonthBeltPoints.js";
import { normalizeWrestlerName } from "@/lib/scoring/parsers/participantParser.js";
import { brandByWrestlerSlugFromRows } from "@/lib/wrestlerBrandLookup";
import { getPersonasForDisplay } from "@/lib/scoring/personaResolution.js";
import { getBeltImageUrlForTitle } from "@/lib/championshipBeltOverlay";
import type { CurrentChampionFromChanges } from "@/lib/championshipCurrentFromChanges";
import {
  CHAMPIONSHIP_CHANGES_TABLE_NAME,
  getCurrentChampionsFromChanges,
  inferReignsFromChampionshipChanges,
} from "@/lib/championshipCurrentFromChanges";
import { getCurrentChampionsFromChampionshipsTable } from "@/lib/championshipCurrentFromTable";
import { normalizeChampionshipHistoryRow } from "@/lib/championshipHistoryNormalize";
import { resolveWrestlerChampionshipTitles, titleKeysCoveredByReignHistory } from "@/lib/wrestlerCurrentChampionships";
import { getFactionStintPointsFromAudit, getTeamScoringAudit } from "@/lib/teamScoring";
import { factionDisplayName } from "@/lib/factionName";
import { getTodayTomorrowYmdET } from "@/lib/home/hubHomeEvents";
import type { LeagueEventDayRow } from "@/lib/league/eventDayRosterMatches";
import { buildFactionUpcomingRosterCards, enrichFactionCardsWithLiveScores } from "@/lib/league/factionUpcomingMatchCards";
import { ManagerAvatar } from "@/app/components/ManagerAvatar";
import { resolvedManagerAvatarUrl } from "@/lib/managerAvatarBucket";
import { FactionSimpleRoster } from "../FactionSimpleRoster";
import {
  adjustRts2026LeagueAggregateBeltPoints,
  beltScoringLastMonthEndInclusive,
} from "@/lib/beltRts2026JulyDeferral";
import {
  beltScoringLastWeekEndSundayInclusive,
  firstEligibleWeekEndSundayForLeagueStart,
} from "@/lib/beltWeeklyHold";
import { getBeltTimelineEvents, getScoringEvents } from "@/lib/scoringEvents";
import { getXpDisplayByUserIds } from "@/lib/xp/getXpDisplayByUserIds";
import XpStatusStrip from "@/app/components/XpStatusStrip";
import { isSalaryCapRosterSetupComplete } from "@/lib/leagueOnboarding";
import { HistoryBackLink } from "@/app/components/HistoryBackButton";

const ALL_TIME_EVENTS_FROM = "2020-01-01";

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

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ slug: string; userId: string }>;
  searchParams?: Promise<{ proposeTradeTo?: string; proposeTrade?: string; addFa?: string; view?: string; layout?: string }>;
};

function normalizeTeamUserIdParam(raw: string): string {
  const t = raw.trim();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(t) ? t.toLowerCase() : t;
}

export async function generateMetadata({ params }: Props) {
  try {
    const { slug, userId: rawUserId } = await params;
    const userId = normalizeTeamUserIdParam(rawUserId);
    const league = await getLeagueBySlug(slug);
    if (!league) return { title: "Faction — Draftastic Fantasy" };
    const members = await getLeagueMembers(league.id);
    const m = members.find((x) => x.user_id === userId || x.user_id.toLowerCase() === userId);
    const name = factionDisplayName(m, "Faction");
    return {
      title: `${name} — ${league.name} — Draftastic Fantasy`,
      description: `Roster and points for ${name}`,
    };
  } catch {
    return { title: "Faction — Draftastic Fantasy" };
  }
}

export default async function TeamUserIdPage({ params, searchParams }: Props) {
  const { slug, userId: rawUserId } = await params;
  const userId = normalizeTeamUserIdParam(rawUserId);
  const sp = searchParams ? await searchParams : {};
  const proposeTradeTo = typeof sp.proposeTradeTo === "string" ? sp.proposeTradeTo.trim() : undefined;
  const proposeTrade = sp.proposeTrade === "1";
  const addFa = typeof sp.addFa === "string" ? sp.addFa.trim() : undefined;
  const view = typeof sp.view === "string" ? sp.view.trim().toLowerCase() : "";
  const layoutParam = typeof sp.layout === "string" ? sp.layout.trim().toLowerCase() : "";
  const league = await getLeagueBySlug(slug);
  if (!league) notFound();

  const { supabase, user: currentUser } = await getServerAuth();
  if (!currentUser) notFound();

  let [members, rostersData, pointsWithBonuses, teamScoringAudit] = await Promise.all([
    getLeagueMembersWithAdminFallback(league.id),
    getRostersForLeague(league.id),
    getPointsByOwnerForLeagueWithBonuses(league.id),
    getTeamScoringAudit(league.id, userId),
  ]);
  const isMember =
    members.some((m) => m.user_id === currentUser.id) ||
    members.some((m) => m.user_id.toLowerCase() === currentUser.id.toLowerCase());
  const isSiteAdminViewer = await getIsSiteAdmin();
  if (!isMember && !isSiteAdminViewer) notFound();

  // Admin support preview: if RLS hides league_rosters for non-member admins, fallback to service-role rosters.
  let rosters = rostersData;
  if (isSiteAdminViewer && !(rosters[userId]?.length > 0)) {
    const adminRosters = await getRostersForLeagueAdmin(league.id);
    if (adminRosters[userId]?.length) rosters = adminRosters;
  }

  let targetMember = members.find(
    (m) => m.user_id === userId || m.user_id.toLowerCase() === userId.toLowerCase()
  );
  if (!targetMember && isSiteAdminViewer) {
    const fromAdmin = await getLeagueMemberForUserAdmin(league.id, userId);
    if (fromAdmin) {
      targetMember = fromAdmin;
      if (!members.some((m) => m.user_id === fromAdmin.user_id)) {
        members = [...members, fromAdmin].sort((a, b) => a.joined_at.localeCompare(b.joined_at));
      }
    }
  }
  if (!targetMember) notFound();

  const isOwnTeam = currentUser.id === userId;
  const isSalaryCapLeague = leagueUsesSalaryCap(league.league_type);

  if (addFa && !isOwnTeam) {
    redirect(
      `/leagues/${slug}/team/${encodeURIComponent(currentUser.id)}?addFa=${encodeURIComponent(addFa)}`
    );
  }

  if ((proposeTradeTo || proposeTrade) && !isOwnTeam) {
    const tradeQuery = new URLSearchParams();
    if (proposeTradeTo) tradeQuery.set("proposeTradeTo", proposeTradeTo);
    if (proposeTrade) tradeQuery.set("proposeTrade", "1");
    redirect(`/leagues/${slug}/team/${encodeURIComponent(currentUser.id)}?${tradeQuery.toString()}`);
  }

  if ((proposeTradeTo || proposeTrade) && isOwnTeam && isSalaryCapLeague) {
    redirect(`/leagues/${slug}/wrestlers/free-agents`);
  }

  if (isOwnTeam && isSalaryCapLeague) {
    const setupComplete = await isSalaryCapRosterSetupComplete(supabase, league.id, userId);
    if (!setupComplete) {
      redirect(`/leagues/${slug}/salary-cap`);
    }
  }

  const isSalaryCapRosterHiddenFromViewer =
    isSalaryCapLeague &&
    !isOwnTeam &&
    !isSiteAdminViewer &&
    !(await isSalaryCapRosterSetupComplete(supabase, league.id, userId));

  if (isSalaryCapRosterHiddenFromViewer) {
    const teamLabelHidden = factionDisplayName(targetMember, "Unknown");
    return (
      <main className="app-page" style={{ maxWidth: 720 }}>
        <p style={{ marginBottom: 16 }}>
          <HistoryBackLink fallbackHref={`/leagues/${slug}`} className="app-link">← Back</HistoryBackLink>
        </p>
        <h1 style={{ marginTop: 0 }}>{teamLabelHidden}</h1>
        <p
          style={{
            marginTop: 16,
            padding: "14px 16px",
            borderRadius: 8,
            background: "var(--color-bg-elevated)",
            border: "1px solid var(--color-border)",
            color: "var(--color-text-muted)",
          }}
        >
          This manager is still building their salary cap roster. You&apos;ll be able to view their faction after they
          complete setup.
        </p>
      </main>
    );
  }

  const simpleFactionView = view === "simple";
  const teamLabel = factionDisplayName(targetMember, "Unknown");

  const factionNavUserIds = members.map((m) => m.user_id);
  const factionNavIndex = factionNavUserIds.indexOf(userId);
  const canNavigateFactions = factionNavUserIds.length > 1 && factionNavIndex >= 0;
  const prevFactionUserId = canNavigateFactions
    ? factionNavUserIds[(factionNavIndex - 1 + factionNavUserIds.length) % factionNavUserIds.length]
    : null;
  const nextFactionUserId = canNavigateFactions
    ? factionNavUserIds[(factionNavIndex + 1) % factionNavUserIds.length]
    : null;
  function labelForFactionNav(uid: string): string {
    const m = members.find((x) => x.user_id === uid);
    return factionDisplayName(m, "Faction");
  }
  const rosterEntries = rosters[userId] ?? [];
  const totalPoints = pointsWithBonuses[userId] ?? 0;
  const xpByUserId = await getXpDisplayByUserIds([userId]);
  const targetXp = xpByUserId[userId];

  const wrestlers =
    (
      await supabase
        .from("wrestlers")
        .select(
          'id, name, gender, brand, image_url, full_body_image_url, dob, "Status", salary_cap_cost'
        )
        .order("name", { ascending: true })
    ).data ?? [];
  const brandBySlugTeamPage = brandByWrestlerSlugFromRows(
    wrestlers.map((w) => ({
      id: w.id,
      brand: (w as { brand?: string | null }).brand ?? null,
    }))
  );
  const wrestlerNamesMap = Object.fromEntries(wrestlers.map((w) => [w.id, w.name ?? w.id]));
  const wrestlerImageUrl: Record<string, string | null> = Object.fromEntries(
    wrestlers.map((w) => [w.id, w.image_url ?? null])
  );
  const rosterAcquiredAtById: Record<string, string | null> = Object.fromEntries(
    teamScoringAudit.activeStints.map((s) => [s.wrestler_id, s.acquired_at ?? null])
  );

  const rosterRules = getRosterRulesForLeague(
    members.length,
    league.season_slug ?? null,
    leagueIncludesNxt(league),
    league.league_type ?? null,
    league.slug
  );

  const frozenCostsByWrestlerId = isSalaryCapLeague
    ? await getLeagueFrozenSalaryCostsForRoster(supabase, league.id)
    : ({} as Record<string, number>);

  const salaryCapCostForWrestler = (wrestlerId: string): number | null => {
    if (!isSalaryCapLeague) return null;
    const entry = rosterEntries.find((e) => e.wrestler_id === wrestlerId);
    const row = wrestlers.find((w) => w.id === wrestlerId) as { brand?: string | null } | undefined;
    return resolveSalaryCapCostForRosterWrestler({
      wrestlerId,
      lockedRosterCost: entry?.salary_cap_cost,
      brand: row?.brand ?? null,
      frozenCostsByWrestlerId,
    });
  };

  let salaryCapRosterSummary: { spent: number; budget: number } | null = null;
  if (isSalaryCapLeague) {
    const [meta, { spent }] = await Promise.all([
      getSalaryCapLeagueMeta(supabase, league.id),
      getSalaryCapSpentForUser(supabase, league.id, userId),
    ]);
    if (meta) salaryCapRosterSummary = { spent, budget: meta.budget };
  }
  const rosterWrestlers = rosterEntries.map((e) => {
    const w = wrestlers.find((x) => x.id === e.wrestler_id) as { id: string; name: string | null; gender?: string | null } | undefined;
    return { id: e.wrestler_id, name: w?.name ?? e.wrestler_id, gender: w?.gender ?? null };
  });

  if (addFa && isOwnTeam) {
    type WrestlerLite = {
      id: string;
      name: string | null;
      gender?: string | null;
      brand?: string | null;
      image_url?: string | null;
    };
    const lite = wrestlers as WrestlerLite[];
    const incomingRow = lite.find((w) => w.id === addFa) ?? null;
    const onMyRoster = rosterEntries.some((e) => e.wrestler_id === addFa);
    let onAnotherRoster = false;
    if (!isSalaryCapLeague) {
      for (const [uid, entries] of Object.entries(rosters)) {
        if (uid === currentUser.id) continue;
        if (entries.some((e) => e.wrestler_id === addFa)) {
          onAnotherRoster = true;
          break;
        }
      }
    }
    const unavailableReason = !incomingRow
      ? "That wrestler could not be found."
      : onMyRoster
        ? "That wrestler is already on your roster."
        : onAnotherRoster
          ? "That wrestler is on another faction. Propose a trade from their page."
          : null;
    let addTradeLockedIds: string[] = [];
    try {
      addTradeLockedIds = await getWrestlerIdsLockedByPendingTrades(league.id, currentUser.id);
    } catch {
      addTradeLockedIds = [];
    }
    let weeklyAddRemaining: number | null = null;
    if (isSalaryCapLeague) {
      const weekly = await getSalaryCapWeeklyFaBudgetStatus(supabase, league.id, currentUser.id);
      weeklyAddRemaining = weekly?.addRemaining ?? null;
    }
    const toCard = (row: WrestlerLite, rosterCost: number | null) => ({
      id: row.id,
      name: row.name?.trim() || row.id,
      gender: row.gender ?? null,
      brand: row.brand ?? null,
      imageUrl: row.image_url ?? null,
      salaryCapCost: rosterCost,
    });
    const addRoster = rosterEntries.map((entry) => {
      const row = lite.find((w) => w.id === entry.wrestler_id);
      const cost = isSalaryCapLeague ? salaryCapCostForWrestler(entry.wrestler_id) : null;
      return toCard(
        row ?? { id: entry.wrestler_id, name: entry.wrestler_id, gender: null, brand: null, image_url: null },
        cost
      );
    });
    const incomingCost =
      incomingRow && isSalaryCapLeague
        ? resolveSalaryCapCostForLeaguePool({
            wrestlerId: incomingRow.id,
            brand: incomingRow.brand ?? null,
            frozenCostsByWrestlerId: frozenCostsByWrestlerId,
          })
        : null;

    return (
      <main className="app-page fa-add-page">
        <p style={{ marginBottom: 16 }}>
          <HistoryBackLink fallbackHref={`/leagues/${slug}`} className="app-link">← Back</HistoryBackLink>
        </p>
        <AddFreeAgentTransaction
          leagueSlug={slug}
          incoming={incomingRow ? toCard(incomingRow, incomingCost) : null}
          unavailableReason={unavailableReason}
          roster={addRoster}
          tradeLockedIds={addTradeLockedIds}
          rosterSize={rosterRules?.rosterSize ?? (isSalaryCapLeague ? SALARY_CAP_MAX_ROSTER_SIZE : 0)}
          minFemale={rosterRules?.minFemale ?? 0}
          minMale={rosterRules?.minMale ?? 0}
          isSalaryCap={isSalaryCapLeague}
          budget={salaryCapRosterSummary?.budget ?? null}
          spent={salaryCapRosterSummary?.spent ?? null}
          weeklyAddRemaining={weeklyAddRemaining}
        />
      </main>
    );
  }

  if (isOwnTeam && !isSalaryCapLeague && (proposeTradeTo || proposeTrade)) {
    type WrestlerLite = {
      id: string;
      name: string | null;
      brand?: string | null;
      image_url?: string | null;
    };
    const lite = wrestlers as WrestlerLite[];
    const toTradeCard = (wrestlerId: string) => {
      const row = lite.find((w) => w.id === wrestlerId);
      return {
        id: wrestlerId,
        name: row?.name?.trim() || wrestlerId,
        brand: row?.brand ?? null,
        imageUrl: row?.image_url ?? null,
      };
    };
    const tradePartners = members
      .filter((m) => m.user_id !== currentUser.id)
      .map((m) => ({ id: m.user_id, name: factionDisplayName(m, "Unknown") }))
      .sort((a, b) => a.name.localeCompare(b.name));
    const rostersByUserId = Object.fromEntries(
      tradePartners.map((partner) => [
        partner.id,
        (rosters[partner.id] ?? []).map((entry) => toTradeCard(entry.wrestler_id)),
      ])
    );
    let tradeLockedIds: string[] = [];
    try {
      tradeLockedIds = await getWrestlerIdsLockedByPendingTrades(league.id, currentUser.id);
    } catch {
      tradeLockedIds = [];
    }
    return (
      <main className="app-page fa-add-page">
        <p style={{ marginBottom: 16 }}>
          <HistoryBackLink fallbackHref={`/leagues/${slug}`} className="app-link">← Back</HistoryBackLink>
        </p>
        <ProposeTradeTransaction
          leagueSlug={slug}
          partners={tradePartners}
          initialPartnerId={proposeTradeTo}
          myRoster={(rosters[currentUser.id] ?? []).map((entry) => toTradeCard(entry.wrestler_id))}
          rostersByUserId={rostersByUserId}
          lockedIds={tradeLockedIds}
        />
      </main>
    );
  }

  const rosterIds = rosterEntries.map((e) => e.wrestler_id);
  let rosterTableRows: WrestlerRow[] = [];
  if (rosterIds.length > 0) {
    const supabaseTable = supabase;
    const startDate = getEffectiveLeagueStartDate(league);
    const [
      scoringEvents,
      eventsBeltInferenceRows,
      { data: rawReigns },
      { data: rawChangeRows, error: changeRowsError },
      currentFromTable,
      currentFromChanges,
    ] = await Promise.all([
      getScoringEvents(),
      getBeltTimelineEvents(league.end_date ?? "", false),
      supabaseTable.from("championship_history").select("*"),
      supabaseTable
        .from(CHAMPIONSHIP_CHANGES_TABLE_NAME)
        .select("championship_type, champion, champion_slug, date")
        .order("date", { ascending: true }),
      getCurrentChampionsFromChampionshipsTable(supabaseTable).catch((): Record<string, CurrentChampionFromChanges> => ({})),
      getCurrentChampionsFromChanges(supabaseTable).catch((): Record<string, CurrentChampionFromChanges> => ({})),
    ]);
    const eventsSinceStart = scoringEvents.filter((event) => String(event.date ?? "").slice(0, 10) >= startDate);
    const eventsAll = scoringEvents.filter((event) => String(event.date ?? "").slice(0, 10) >= ALL_TIME_EVENTS_FROM);
    const fullWrestlers = wrestlers.filter((w) => rosterIds.includes(w.id));
    const tableReigns = (rawReigns ?? [])
      .map((row) => normalizeChampionshipHistoryRow(row as Record<string, unknown>))
      .sort((a, b) => {
        const ax = (a.won_date ?? a.start_date ?? "").slice(0, 10);
        const bx = (b.won_date ?? b.start_date ?? "").slice(0, 10);
        return ax.localeCompare(bx);
      }) as ChampionshipReign[];
    const changesReigns = inferReignsFromChampionshipChanges(
      changeRowsError ? [] : (rawChangeRows ?? [])
    );
    const inferredReigns = inferReignsFromEvents(
      filterEventsForBeltReignInference(
        (eventsBeltInferenceRows ?? []) as Parameters<typeof inferReignsFromEvents>[0],
        league.end_date
      ) as Parameters<typeof inferReignsFromEvents>[0]
    );
    const reigns = mergeReigns(tableReigns, [...inferredReigns, ...changesReigns]) as ChampionshipReign[];
    const eventsSinceStartForLeague = (eventsSinceStart ?? []).filter((e) =>
      eventCountsForLeagueMatchPoints(e, league.season_slug)
    );
    const pointsBySlugSinceStart = aggregateWrestlerPoints(eventsSinceStartForLeague, brandBySlugTeamPage);
    const pointsBySlugAllTime = aggregateWrestlerPoints(eventsAll ?? [], brandBySlugTeamPage);
    const matchStatsBySlugSinceStart = aggregateWrestlerMatchStats(eventsSinceStartForLeague);
    const matchStatsBySlugAllTime = aggregateWrestlerMatchStats(eventsAll ?? []);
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
    const currentChampionsBySlug = getCurrentChampionsBySlug(reigns);
    rosterTableRows = fullWrestlers.map((w: { id: string; name: string | null; gender: string | null; brand: string | null; image_url?: string | null; full_body_image_url?: string | null; dob?: string | null; Status?: string | null }) => {
      const slugKey = w.id;
      const nameKey = w.name ? normalizeWrestlerName(w.name) : "";
      const idKey = normalizeWrestlerName(String(w.id));
      const canonicalKey = nameKey || (slugKey ? normalizeWrestlerName(String(slugKey)) : "") || slugKey;
      const points = getPointsForWrestler(pointsBySlugSinceStart, slugKey, nameKey);
      const pointsAllTime = getPointsForWrestler(pointsBySlugAllTime, slugKey, nameKey);
      const matchStats = getMatchStatsForWrestler(matchStatsBySlugSinceStart, slugKey, nameKey);
      const matchStatsAllTime = getMatchStatsForWrestler(matchStatsBySlugAllTime, slugKey, nameKey);
      const extraBelt = getMonthlyBeltForWrestler(endOfMonthBeltPoints, slugKey, w.name ?? undefined, todayYmd);
      const beltPoints = points.beltPoints + extraBelt;
      const totalPoints = points.rsPoints + points.plePoints + beltPoints;
      const beltPointsAllTime = pointsAllTime.beltPoints + extraBelt;
      const totalPointsAllTime = pointsAllTime.rsPoints + pointsAllTime.plePoints + beltPointsAllTime;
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
        full_body_image_url: (w as { full_body_image_url?: string }).full_body_image_url ?? null,
        dob: (w as { dob?: string }).dob ?? null,
        rsPoints: points.rsPoints,
        plePoints: points.plePoints,
        beltPoints,
        totalPoints,
        rsPoints2025: 0,
        plePoints2025: 0,
        beltPoints2025: 0,
        totalPoints2025: 0,
        rsPoints2026: 0,
        plePoints2026: 0,
        beltPoints2026: 0,
        totalPoints2026: 0,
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
        mw2025: 0,
        win2025: 0,
        loss2025: 0,
        nc2025: 0,
        dqw2025: 0,
        dql2025: 0,
        mw2026: 0,
        win2026: 0,
        loss2026: 0,
        nc2026: 0,
        dqw2026: 0,
        dql2026: 0,
        mwAllTime: matchStatsAllTime.mw,
        winAllTime: matchStatsAllTime.win,
        lossAllTime: matchStatsAllTime.loss,
        ncAllTime: matchStatsAllTime.nc,
        dqwAllTime: matchStatsAllTime.dqw,
        dqlAllTime: matchStatsAllTime.dql,
        personaDisplay: getPersonasForDisplay(w.id) ?? null,
        status: (raw.Status ?? raw.status) != null ? String(raw.Status ?? raw.status) : null,
        currentChampionship: titles.length > 0 ? titles.join(", ") : null,
        championBeltImageUrl: titles.length > 0 ? getBeltImageUrlForTitle(titles[0], w.gender) : null,
      };
    });
  }

  let tradeLockedWrestlerIds: string[] = [];
  let salaryCapWeeklyFaBudget: Awaited<ReturnType<typeof getSalaryCapWeeklyFaBudgetStatus>> = null;
  if (isOwnTeam) {
    try {
      tradeLockedWrestlerIds = await getWrestlerIdsLockedByPendingTrades(league.id, currentUser.id);
    } catch {
      tradeLockedWrestlerIds = [];
    }
    if (leagueUsesSalaryCap(league.league_type)) {
      salaryCapWeeklyFaBudget = await getSalaryCapWeeklyFaBudgetStatus(supabase, league.id, currentUser.id);
    }
  }

  let factionMultiplier: {
    ui: MultiplierWeekUi;
    weekStart: string;
    pick: { kind: "multiply" | "block"; ownerId: string } | null;
  } | null = null;
  if (leagueUsesMultipliers(league.slug) && isMember) {
    const leagueStart = getEffectiveLeagueStartDate(league);
    const leagueEnd = league.end_date ?? "";
    const weeks = getWeeksInRange(leagueStart, leagueEnd);
    const weekStart = getCurrentFantasyWeekStartForLeague(leagueStart, leagueEnd);
    if (weeks.includes(weekStart)) {
      const [weeklyMatchups, weekRosters, seededMemberUserIds] = await Promise.all([
        getLeagueWeeklyMatchups(league.id),
        getRostersForLeagueForWeek(league.id, weekStart),
        getXpSeededMemberUserIds(members.map((member) => member.user_id), supabase),
      ]);
      const memberByUserId = Object.fromEntries(members.map((member) => [member.user_id, member]));
      const ui = await loadMultiplierWeekUi({
        league,
        userId: currentUser.id,
        weekStart,
        weeks,
        members,
        memberByUserId,
        matchups: weeklyMatchups,
        seededMemberUserIds,
        rosters: weekRosters,
        wrestlerNames: Object.fromEntries(wrestlers.map((wrestler) => [wrestler.id, wrestler.name ?? wrestler.id])),
      });
      const games = getScheduledMatchupsForWeek({
        weekStart,
        weekStarts: weeks,
        memberUserIds: members.map((member) => member.user_id),
        seededMemberUserIds,
        maxTeams: league.max_teams ?? null,
        draftStatus: league.draft_status ?? null,
        weeklyResults: weeklyMatchups,
        leagueSlug: league.slug,
      });
      const myGame = games.find((game) => game.userIds.includes(currentUser.id));
      const pick = isOwnTeam
        ? { kind: "multiply" as const, ownerId: currentUser.id }
        : myGame?.userIds.includes(userId)
          ? { kind: "block" as const, ownerId: userId }
          : null;
      factionMultiplier = { ui, weekStart, pick };
    }
  }

  if (simpleFactionView) {
    const initialLayout = layoutParam === "list" || layoutParam === "cards" || layoutParam === "matches" ? layoutParam : null;
    const rosterCardWrestlers = rosterTableRows.map((w) => {
      const stintPts = getFactionStintPointsFromAudit(teamScoringAudit, w.id);
      const { rsPoints, plePoints, beltPoints } = stintPts;
      const totalPoints = stintPts.total;
      return {
        id: w.id,
        name: w.name,
        brand: w.brand,
        acquiredAt: rosterAcquiredAtById[w.id] ?? null,
        rsPoints,
        plePoints,
        beltPoints,
        totalPoints,
        mw: w.mw ?? 0,
        championBeltImageUrl: w.championBeltImageUrl,
        image_url: w.image_url,
        full_body_image_url: (w as { full_body_image_url?: string | null }).full_body_image_url ?? null,
        salaryCapCost: salaryCapCostForWrestler(w.id),
      };
    });
    const factionLockedMarks = factionMultiplier?.ui.locked
      ? factionMultiplier.ui.lockedMarksByOwner[userId] ?? {}
      : null;
    const factionPicksEditable = Boolean(factionMultiplier?.pick && !factionMultiplier.ui.locked);
    const wrestlerNameByIdForSimple = Object.fromEntries(
      wrestlers.map((w) => [w.id, (w.name ?? w.id).trim()])
    );
    const wrestlerImageByIdForSimple = Object.fromEntries(wrestlers.map((w) => [w.id, w.image_url ?? null]));
    const targetRosterWrestlerIdsForSimple = rosterEntries.map((e) => e.wrestler_id);
    const todayYmdEtSimple = getTodayTomorrowYmdET().today;
    const { data: upcomingEventsRowsSimple } = await supabase
      .from("events")
      .select("id, name, date, location, matches, status")
      .gte("date", todayYmdEtSimple)
      .order("date", { ascending: true })
      .order("name", { ascending: true })
      .limit(36);

    const upcomingCandidatesSimple = ((upcomingEventsRowsSimple ?? []) as LeagueEventDayRow[]).filter((e) => {
      if (!eventCountsForLeagueMatchPoints(e, league.season_slug)) return false;
      const s = String(e.status ?? "").toLowerCase().trim();
      const d = String(e.date ?? "").trim().slice(0, 10);
      if (d === todayYmdEtSimple && s === "completed") return true;
      return s !== "completed";
    });
    const eventByIdForSimple = new Map<string, LeagueEventDayRow>();
    for (const ev of upcomingCandidatesSimple) eventByIdForSimple.set(ev.id, ev);
    let upcomingFactionCardsSimple = upcomingCandidatesSimple.flatMap((ev) =>
      buildFactionUpcomingRosterCards(
        ev,
        targetRosterWrestlerIdsForSimple,
        wrestlerNameByIdForSimple,
        wrestlerImageByIdForSimple
      )
    );
    if (upcomingFactionCardsSimple.length > 24) {
      upcomingFactionCardsSimple = upcomingFactionCardsSimple.slice(0, 24);
    }
    upcomingFactionCardsSimple = enrichFactionCardsWithLiveScores(eventByIdForSimple, upcomingFactionCardsSimple);

    return (
      <main
        style={{
          fontFamily: "system-ui, sans-serif",
          padding: 24,
          maxWidth: 1200,
          margin: "0 auto",
          fontSize: 16,
          lineHeight: 1.5,
        }}
      >
        {factionPicksEditable && factionMultiplier?.pick ? (
          <MultiplierPickProvider
            leagueSlug={slug}
            weekStart={factionMultiplier.weekStart}
            viewerUserId={currentUser.id}
            open={factionMultiplier.ui.open}
            locked={factionMultiplier.ui.locked}
            uses={factionMultiplier.ui.uses}
            initialMultiplierId={factionMultiplier.ui.myPick?.multiplier_wrestler_id ?? null}
            initialBlockId={factionMultiplier.ui.myPick?.block_wrestler_id ?? null}
            initialBlockOwnerId={factionMultiplier.ui.myPick?.block_target_user_id ?? null}
          >
            <MultiplierPickStatus
              lockLabel={factionMultiplier.ui.lockLabel}
              mode={factionMultiplier.pick.kind === "multiply" ? "multiply" : "block"}
            />
            <FactionSimpleRoster
          leagueSlug={slug}
          leagueName={league.name}
          teamUserId={userId}
          isOwnFaction={isOwnTeam}
          multiplierPick={factionMultiplier.pick}
          multiplierUses={factionMultiplier.ui.uses}
          multiplierLockedMarks={factionLockedMarks}
          factionOptions={members.map((m) => ({
            userId: m.user_id,
            label: factionDisplayName(m, "Faction"),
          }))}
          teamLabel={teamLabel}
          totalPoints={totalPoints}
          rosterSize={rosterEntries.length}
          rosterCap={rosterRules?.rosterSize ?? 0}
          minFemale={rosterRules?.minFemale ?? 0}
          minMale={rosterRules?.minMale ?? 0}
          wrestlers={rosterCardWrestlers}
          salaryCapSummary={salaryCapRosterSummary}
          salaryCapMove={
            isSalaryCapLeague && salaryCapRosterSummary && salaryCapWeeklyFaBudget
              ? {
                  budget: salaryCapRosterSummary.budget,
                  spent: salaryCapRosterSummary.spent,
                  weeklyAddRemaining: salaryCapWeeklyFaBudget.addRemaining,
                  weeklyDropRemaining: salaryCapWeeklyFaBudget.dropRemaining,
                }
              : null
          }
          tradeLockedWrestlerIds={tradeLockedWrestlerIds}
          upcomingMatches={upcomingFactionCardsSimple.map((c) => ({
            key: c.key,
            eventName: c.eventName,
            eventDateLabel: c.eventDateLabel,
            eventHref: c.eventHref,
            wrestlerName: c.wrestlerName,
            matchLabel: c.matchLabel,
            isChampionship: c.isChampionship,
            isSpecialStipulation: c.isSpecialStipulation,
            matchPoints: c.matchPoints,
          }))}
          initialLayout={initialLayout}
            />
          </MultiplierPickProvider>
        ) : (
          <>
          {factionMultiplier?.ui.locked ? (
            <p className="multiplier-pick-status">Picks are locked for this week. 2x and Blocked marks show this week&apos;s multipliers and blocks. A blocked wrestler earns no points this week.</p>
          ) : null}
          <FactionSimpleRoster
            leagueSlug={slug}
            leagueName={league.name}
            teamUserId={userId}
            isOwnFaction={isOwnTeam}
            multiplierUses={factionMultiplier?.ui.uses ?? null}
            multiplierLockedMarks={factionLockedMarks}
            factionOptions={members.map((m) => ({
              userId: m.user_id,
              label: factionDisplayName(m, "Faction"),
            }))}
            teamLabel={teamLabel}
            totalPoints={totalPoints}
            rosterSize={rosterEntries.length}
            rosterCap={rosterRules?.rosterSize ?? 0}
            minFemale={rosterRules?.minFemale ?? 0}
            minMale={rosterRules?.minMale ?? 0}
            wrestlers={rosterCardWrestlers}
            salaryCapSummary={salaryCapRosterSummary}
            salaryCapMove={
              isSalaryCapLeague && salaryCapRosterSummary && salaryCapWeeklyFaBudget
                ? {
                    budget: salaryCapRosterSummary.budget,
                    spent: salaryCapRosterSummary.spent,
                    weeklyAddRemaining: salaryCapWeeklyFaBudget.addRemaining,
                    weeklyDropRemaining: salaryCapWeeklyFaBudget.dropRemaining,
                  }
                : null
            }
            tradeLockedWrestlerIds={tradeLockedWrestlerIds}
            upcomingMatches={upcomingFactionCardsSimple.map((c) => ({
              key: c.key,
              eventName: c.eventName,
              eventDateLabel: c.eventDateLabel,
              eventHref: c.eventHref,
              wrestlerName: c.wrestlerName,
              matchLabel: c.matchLabel,
              isChampionship: c.isChampionship,
              isSpecialStipulation: c.isSpecialStipulation,
              matchPoints: c.matchPoints,
            }))}
            initialLayout={initialLayout}
          />
          </>
        )}
      </main>
    );
  }

  const rosterByWrestlerForTable: Record<string, { ownerName: string; ownerUserId: string }> = {};
  if (rosterTableRows.length > 0) {
    for (const w of rosterTableRows) {
      rosterByWrestlerForTable[w.id] = {
        ownerName: factionDisplayName(targetMember, "My faction"),
        ownerUserId: userId,
      };
    }
  }

  const draftedIds = new Set<string>();
  for (const entries of Object.values(rosters)) for (const e of entries) draftedIds.add(e.wrestler_id);
  const freeAgents = wrestlers.filter((w) => !draftedIds.has(w.id));
  const otherMembers = members.filter((m) => m.user_id !== currentUser.id);
  const memberByUserId = Object.fromEntries(members.map((m) => [m.user_id, m]));

  let tradeProposals: Awaited<ReturnType<typeof getTradeProposalsForLeague>> = [];
  try {
    tradeProposals = await getTradeProposalsForLeague(league.id);
  } catch {
    // Tables may not exist
  }
  const tradesForMe = tradeProposals.filter(
    (p) => p.status === "pending" && p.to_user_id === currentUser.id
  );

  const wrestlerNameByIdForRecent = Object.fromEntries(
    wrestlers.map((w) => [w.id, (w.name ?? w.id).trim()])
  );
  const wrestlerImageById = Object.fromEntries(wrestlers.map((w) => [w.id, w.image_url ?? null]));
  const targetRosterWrestlerIds = rosterEntries.map((e) => e.wrestler_id);
  const todayYmdEt = getTodayTomorrowYmdET().today;

  const { data: upcomingEventsRows } = await supabase
    .from("events")
    .select("id, name, date, location, matches, status")
    .gte("date", todayYmdEt)
    .order("date", { ascending: true })
    .order("name", { ascending: true })
    .limit(48);

  // Keep non-completed (upcoming / live) plus **today’s completed** shows so boxes + scores stay for the full ET
  // calendar day after the event finishes; they drop off once the date rolls to tomorrow.
  const upcomingCandidates = ((upcomingEventsRows ?? []) as LeagueEventDayRow[]).filter((e) => {
    if (!eventCountsForLeagueMatchPoints(e, league.season_slug)) return false;
    const s = String(e.status ?? "").toLowerCase().trim();
    const d = String(e.date ?? "").trim().slice(0, 10);
    if (d === todayYmdEt && s === "completed") return true;
    return s !== "completed";
  });

  const eventByIdForFactionCards = new Map<string, LeagueEventDayRow>();
  for (const ev of upcomingCandidates) eventByIdForFactionCards.set(ev.id, ev);

  const MAX_UPCOMING_CARDS = 48;
  let upcomingFactionCards = upcomingCandidates.flatMap((ev) =>
    buildFactionUpcomingRosterCards(ev, targetRosterWrestlerIds, wrestlerNameByIdForRecent, wrestlerImageById)
  );
  if (upcomingFactionCards.length > MAX_UPCOMING_CARDS) {
    upcomingFactionCards = upcomingFactionCards.slice(0, MAX_UPCOMING_CARDS);
  }

  upcomingFactionCards.sort((a, b) => {
    const da = (a.eventDateYmd || "").localeCompare(b.eventDateYmd || "");
    if (da !== 0) return da;
    return a.wrestlerName.localeCompare(b.wrestlerName);
  });

  upcomingFactionCards = enrichFactionCardsWithLiveScores(eventByIdForFactionCards, upcomingFactionCards);

  return (
    <main
      className="faction-team-page"
      style={{
        fontFamily: "system-ui, sans-serif",
        maxWidth: 1200,
        margin: "0 auto",
        fontSize: 16,
        lineHeight: 1.5,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          marginBottom: 6,
          flexWrap: "wrap",
        }}
      >
        {prevFactionUserId != null && (
          <Link
            href={`/leagues/${slug}/team/${encodeURIComponent(prevFactionUserId)}`}
            aria-label={`Previous faction: ${labelForFactionNav(prevFactionUserId)}`}
            title={`Previous: ${labelForFactionNav(prevFactionUserId)}`}
            style={{
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 44,
              height: 44,
              borderRadius: 10,
              color: "#1a73e8",
              textDecoration: "none",
              fontSize: "1.75rem",
              fontWeight: 700,
              lineHeight: 1,
              border: "1px solid rgba(26, 115, 232, 0.35)",
              background: "rgba(26, 115, 232, 0.06)",
            }}
          >
            ‹
          </Link>
        )}
        <div style={{ flex: "1 1 auto" }} />
        {nextFactionUserId != null && (
          <Link
            href={`/leagues/${slug}/team/${encodeURIComponent(nextFactionUserId)}`}
            aria-label={`Next faction: ${labelForFactionNav(nextFactionUserId)}`}
            title={`Next: ${labelForFactionNav(nextFactionUserId)}`}
            style={{
              flexShrink: 0,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              width: 44,
              height: 44,
              borderRadius: 10,
              color: "#1a73e8",
              textDecoration: "none",
              fontSize: "1.75rem",
              fontWeight: 700,
              lineHeight: 1,
              border: "1px solid rgba(26, 115, 232, 0.35)",
              background: "rgba(26, 115, 232, 0.06)",
            }}
          >
            ›
          </Link>
        )}
      </div>
      <section className="faction-team-hero">
        <div className="faction-team-profile">
          <div className="faction-team-avatar-wrap">
            <ManagerAvatar
              avatarUrl={resolvedManagerAvatarUrl(targetMember)}
              fallbackLetter={(teamLabel.trim().charAt(0) || "?").toUpperCase()}
              size={132}
              radius="14px"
              alt={`${teamLabel} avatar`}
              variant="sidebar"
            />
          </div>
          <div className="faction-team-profile-text">
            <h1 className="faction-team-title">{teamLabel}</h1>
            {targetMember.manager_catchphrase?.trim() ? (
              <p
                style={{
                  margin: "0 0 8px",
                  fontSize: 17,
                  fontStyle: "italic",
                  color: "#6b4f1d",
                  fontWeight: 600,
                }}
              >
                "{targetMember.manager_catchphrase.trim()}"
              </p>
            ) : null}
            <p style={{ margin: "0 0 10px" }}>
              <span
                style={{
                  display: "inline-block",
                  padding: "6px 16px",
                  borderRadius: 999,
                  background: "linear-gradient(135deg, #c00 0%, #7a0000 100%)",
                  color: "#fff",
                  fontWeight: 800,
                  letterSpacing: 0.5,
                  fontSize: 20,
                  boxShadow: "0 4px 12px rgba(0,0,0,0.25)",
                }}
              >
                {totalPoints} pts
              </span>
            </p>
            {targetXp ? <XpStatusStrip totalXp={targetXp.totalXp} /> : null}
            <p style={{ margin: 0 }}>
              <Link
                href={`/leagues/${slug}/team/${encodeURIComponent(userId)}/scoreboard`}
                style={{ color: "#1a73e8", textDecoration: "none", fontWeight: 700 }}
              >
                View Faction Scoreboard
              </Link>
            </p>
            {upcomingFactionCards.length > 0 ? (
              <a href="#faction-upcoming-matches" className="faction-team-upcoming-jump">
                Upcoming matches ({upcomingFactionCards.length}) ↓
              </a>
            ) : null}
          </div>
        </div>
        <div className="faction-team-upcoming" id="faction-upcoming-matches">
          <h2 className="faction-team-upcoming-title">Upcoming Matches</h2>
          {upcomingFactionCards.length > 0 ? (
            <div className="faction-team-upcoming-grid">
              {upcomingFactionCards.map((c) => (
                <div key={c.key} className="faction-team-upcoming-card">
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      color: "#f8fafc",
                      background: "linear-gradient(90deg, #1e40af, #2563eb)",
                      padding: "6px 10px",
                      lineHeight: 1.25,
                    }}
                  >
                    {c.eventDateLabel}
                    {" · "}
                    {c.eventName}
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 10,
                      alignItems: "flex-start",
                      padding: c.matchPoints !== undefined ? "8px 10px 30px 10px" : "8px 10px",
                      position: "relative",
                    }}
                  >
                    <div style={{ flexShrink: 0 }}>
                      {c.imageUrl ? (
                        <Image
                          src={c.imageUrl}
                          alt=""
                          width={40}
                          height={40}
                          sizes="40px"
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: "50%",
                            objectFit: "cover",
                            border: "1px solid #e5e7eb",
                          }}
                        />
                      ) : (
                        <div
                          style={{
                            width: 40,
                            height: 40,
                            borderRadius: "50%",
                            background: "#e5e7eb",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 18,
                            color: "#9ca3af",
                          }}
                          aria-hidden
                        >
                          &#128100;
                        </div>
                      )}
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div style={{ fontWeight: 800, fontSize: 13, color: "#111827", lineHeight: 1.25 }}>
                        {c.wrestlerName}
                      </div>
                      <div style={{ fontSize: 11, color: "#6b7280", marginTop: 3, lineHeight: 1.3 }}>
                        {c.matchLabel}
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 6 }}>
                        {c.isChampionship ? (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 800,
                              textTransform: "uppercase",
                              letterSpacing: "0.04em",
                              color: "#92400e",
                              background: "#fef3c7",
                              border: "1px solid #fcd34d",
                              borderRadius: 999,
                              padding: "2px 8px",
                            }}
                          >
                            Title
                          </span>
                        ) : null}
                        {c.isSpecialStipulation ? (
                          <span
                            style={{
                              fontSize: 10,
                              fontWeight: 800,
                              textTransform: "uppercase",
                              letterSpacing: "0.04em",
                              color: "#1e40af",
                              background: "#dbeafe",
                              border: "1px solid #93c5fd",
                              borderRadius: 999,
                              padding: "2px 8px",
                            }}
                          >
                            Stipulation
                          </span>
                        ) : null}
                      </div>
                      <div style={{ marginTop: 6 }}>
                        <Link
                          href={c.eventHref}
                          style={{ fontSize: 11, color: "#1a73e8", textDecoration: "none", fontWeight: 700 }}
                        >
                          Event details →
                        </Link>
                      </div>
                    </div>
                    {c.matchPoints !== undefined ? (
                      <div
                        style={{
                          position: "absolute",
                          right: 8,
                          bottom: 6,
                          fontSize: 14,
                          fontWeight: 800,
                          color: c.matchPoints === null ? "#9ca3af" : "#111827",
                          lineHeight: 1,
                          pointerEvents: "none",
                        }}
                        aria-label={
                          c.matchPoints === null
                            ? "Fantasy points not available yet for this match"
                            : `Fantasy points: ${c.matchPoints}`
                        }
                      >
                        {c.matchPoints === null ? "—" : `${c.matchPoints >= 0 ? "+" : ""}${c.matchPoints}`}
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ margin: 0, fontSize: 14, color: "#666" }}>
              No upcoming matches yet.
            </p>
          )}
        </div>
      </section>

      <section style={{ marginBottom: 32 }}>
        <h2 style={{ fontSize: "1.1rem", marginBottom: 8 }}>
          {isOwnTeam ? "My faction roster" : "Roster"}
        </h2>
        {isSalaryCapLeague && salaryCapRosterSummary ? (
          <p style={{ fontSize: 14, color: "#666", marginBottom: 24 }}>
            <strong style={{ color: "#166534" }}>${salaryCapRosterSummary.spent}</strong> / $
            {salaryCapRosterSummary.budget} roster value · {rosterEntries.length} wrestlers
          </p>
        ) : rosterRules ? (
          <p style={{ fontSize: 14, color: "#666", marginBottom: 24 }}>
            {rosterEntries.length} / {rosterRules.rosterSize} wrestlers (min {rosterRules.minFemale} female, min{" "}
            {rosterRules.minMale} male).
          </p>
        ) : null}
        {factionMultiplier?.ui.locked ? (
          <p className="multiplier-pick-status">Picks are locked for this week. 2x and Blocked marks show this week&apos;s multipliers and blocks. A blocked wrestler earns no points this week.</p>
        ) : null}
        {factionMultiplier?.pick && !factionMultiplier.ui.locked ? (
          <MultiplierPickProvider
            leagueSlug={slug}
            weekStart={factionMultiplier.weekStart}
            viewerUserId={currentUser.id}
            open={factionMultiplier.ui.open}
            locked={factionMultiplier.ui.locked}
            uses={factionMultiplier.ui.uses}
            initialMultiplierId={factionMultiplier.ui.myPick?.multiplier_wrestler_id ?? null}
            initialBlockId={factionMultiplier.ui.myPick?.block_wrestler_id ?? null}
            initialBlockOwnerId={factionMultiplier.ui.myPick?.block_target_user_id ?? null}
          >
            <MultiplierPickStatus
              lockLabel={factionMultiplier.ui.lockLabel}
              mode={factionMultiplier.pick.kind === "multiply" ? "multiply" : "block"}
            />
            {rosterTableRows.length > 0 ? (
          <RosterCardGrid
            wrestlers={rosterTableRows.map((w) => {
              const stintPts = getFactionStintPointsFromAudit(teamScoringAudit, w.id);
              const { rsPoints, plePoints, beltPoints } = stintPts;
              const totalPoints = stintPts.total;
              return {
                id: w.id,
                name: w.name,
                brand: w.brand,
                acquiredAt: rosterAcquiredAtById[w.id] ?? null,
                rsPoints,
                plePoints,
                beltPoints,
                totalPoints,
                mw: w.mw ?? 0,
                championBeltImageUrl: w.championBeltImageUrl,
                image_url: w.image_url,
                full_body_image_url: (w as { full_body_image_url?: string | null }).full_body_image_url ?? null,
                salaryCapCost: salaryCapCostForWrestler(w.id),
              };
            })}
            leagueSlug={slug}
            teamUserId={userId}
            viewerUserId={currentUser.id}
            showDrop={isOwnTeam}
            showTrade
            isOwnTeam={isOwnTeam}
            tradeLockedWrestlerIds={isOwnTeam ? tradeLockedWrestlerIds : undefined}
            salaryCapMove={
              isSalaryCapLeague && salaryCapRosterSummary && salaryCapWeeklyFaBudget
                ? {
                    budget: salaryCapRosterSummary.budget,
                    spent: salaryCapRosterSummary.spent,
                    weeklyAddRemaining: salaryCapWeeklyFaBudget.addRemaining,
                    weeklyDropRemaining: salaryCapWeeklyFaBudget.dropRemaining,
                  }
                : null
            }
            multiplierPick={factionMultiplier.pick}
            multiplierUses={factionMultiplier.ui.uses}
            multiplierLockedMarks={null}
          />
            ) : (
          <p style={{ color: "#666", fontSize: 14 }}>
            {isOwnTeam
              ? "No wrestlers on your roster yet. Add wrestlers via the draft or free agent signings."
              : "This faction has no wrestlers on the roster yet."}
          </p>
            )}
          </MultiplierPickProvider>
        ) : rosterTableRows.length > 0 ? (
          <RosterCardGrid
            wrestlers={rosterTableRows.map((w) => {
              const stintPts = getFactionStintPointsFromAudit(teamScoringAudit, w.id);
              const { rsPoints, plePoints, beltPoints } = stintPts;
              const totalPoints = stintPts.total;
              return {
                id: w.id,
                name: w.name,
                brand: w.brand,
                acquiredAt: rosterAcquiredAtById[w.id] ?? null,
                rsPoints,
                plePoints,
                beltPoints,
                totalPoints,
                mw: w.mw ?? 0,
                championBeltImageUrl: w.championBeltImageUrl,
                image_url: w.image_url,
                full_body_image_url: (w as { full_body_image_url?: string | null }).full_body_image_url ?? null,
                salaryCapCost: salaryCapCostForWrestler(w.id),
              };
            })}
            leagueSlug={slug}
            teamUserId={userId}
            viewerUserId={currentUser.id}
            showDrop={isOwnTeam}
            showTrade
            isOwnTeam={isOwnTeam}
            tradeLockedWrestlerIds={isOwnTeam ? tradeLockedWrestlerIds : undefined}
            salaryCapMove={
              isSalaryCapLeague && salaryCapRosterSummary && salaryCapWeeklyFaBudget
                ? {
                    budget: salaryCapRosterSummary.budget,
                    spent: salaryCapRosterSummary.spent,
                    weeklyAddRemaining: salaryCapWeeklyFaBudget.addRemaining,
                    weeklyDropRemaining: salaryCapWeeklyFaBudget.dropRemaining,
                  }
                : null
            }
            multiplierUses={factionMultiplier?.ui.uses ?? null}
            multiplierLockedMarks={
              factionMultiplier?.ui.locked ? factionMultiplier.ui.lockedMarksByOwner[userId] ?? {} : null
            }
          />
        ) : (
          <p style={{ color: "#666", fontSize: 14 }}>
            {isOwnTeam
              ? "No wrestlers on your roster yet. Add wrestlers via the draft or free agent signings."
              : "This faction has no wrestlers on the roster yet."}
          </p>
        )}
      </section>

      {teamScoringAudit.formerStints.length > 0 && (() => {
        const allFormer = teamScoringAudit.formerStints;
        const formerWithPoints = allFormer.filter((s) => s.points.total > 0);
        const formerLogHref = `/leagues/${slug}/team/${encodeURIComponent(userId)}/former-roster`;
        return (
          <section style={{ marginBottom: 32 }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "baseline",
                gap: "8px 16px",
                marginBottom: 12,
              }}
            >
              <h2 style={{ fontSize: "1.1rem", margin: 0 }}>Former {teamLabel}</h2>
              <Link
                href={formerLogHref}
                style={{ fontSize: 14, color: "#1a73e8", textDecoration: "none", fontWeight: 600 }}
              >
                See full log of former {teamLabel}
              </Link>
            </div>
            <p style={{ fontSize: 14, color: "#666", marginBottom: 12 }}>
              Past roster stints where this faction earned fantasy points. Zero-point stays are hidden here but kept in
              the full log.
            </p>
            {formerWithPoints.length > 0 ? (
              <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
                {formerWithPoints.map((stint) => (
                  <li
                    key={`${stint.wrestlerId}-${stint.acquiredAt}-${stint.releasedAt}`}
                    style={{
                      padding: "10px 0",
                      borderBottom: "1px solid #eee",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                      flexWrap: "wrap",
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, color: "#1f2937" }}>
                        {wrestlerNamesMap[stint.wrestlerId] ?? stint.wrestlerId}
                      </div>
                      <div style={{ fontSize: 12, color: "#6b7280" }}>
                        {stint.acquiredAt} - {stint.releasedAt}
                      </div>
                    </div>
                    <div style={{ fontWeight: 700, color: "#111827" }}>
                      {stint.points.total} pts
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ fontSize: 14, color: "#6b7280", margin: 0 }}>
                No former roster members scored points while on this faction yet.{" "}
                <Link href={formerLogHref} style={{ color: "#1a73e8", fontWeight: 600 }}>
                  See full log
                </Link>{" "}
                for every add and drop.
              </p>
            )}
          </section>
        );
      })()}

      {isOwnTeam && (
        <>
          {salaryCapWeeklyFaBudget ? <SalaryCapWeeklyFaBudget status={salaryCapWeeklyFaBudget} /> : null}
          {!isSalaryCapLeague ? (
            <section id="propose-trade" style={{ marginBottom: 32, scrollMarginTop: 16 }}>
              <h2 style={{ fontSize: "1.1rem", marginBottom: 12 }}>Propose trade</h2>
              <p style={{ fontSize: 14, color: "#666", marginBottom: 12 }}>
                Offer wrestlers to another manager and request wrestlers in return. They can accept, decline, or counter. If both agree, the GM must approve the trade.
              </p>
              <Link href={`/leagues/${slug}/team?proposeTrade=1`} className="fa-add__open-spot" style={{ textDecoration: "none" }}>
                Propose a trade
              </Link>
            </section>
          ) : null}

          <section id="request-release" style={{ marginBottom: 32, scrollMarginTop: 16 }}>
            <h2 style={{ fontSize: "1.1rem", marginBottom: 12 }}>Drop wrestler</h2>
            {isSalaryCapLeague ? (
              <p style={{ fontSize: 14, color: "#666", marginBottom: 12 }}>
                Use Drop on a roster card. You can spend that salary on free agents right away, or drop now and keep the cap space for later. Nothing is final until you confirm.
              </p>
            ) : (
              <>
            <p style={{ fontSize: 14, color: "#666", marginBottom: 12 }}>
              Drop a wrestler from your roster. Takes effect immediately (first come, first serve).
            </p>
            {tradeLockedWrestlerIds.length > 0 && (
              <p
                style={{
                  fontSize: 14,
                  color: "#9a3412",
                  background: "rgba(251, 191, 36, 0.15)",
                  border: "1px solid rgba(217, 119, 6, 0.45)",
                  borderRadius: 8,
                  padding: "10px 12px",
                  marginBottom: 12,
                }}
              >
                <strong>Pending trade:</strong> wrestlers involved in a trade that isn’t finished yet (including
                someone you picked to drop to make room for a trade you accepted) can’t be dropped until that
                trade is cancelled or completes.
              </p>
            )}
            {rosterWrestlers.length === 0 ? (
              <p style={{ color: "#666" }}>Your roster is empty.</p>
            ) : (
              <ProposeReleaseForm
                leagueSlug={slug}
                rosterWrestlers={rosterWrestlers}
                rosterRules={rosterRules}
                freeAgents={freeAgents.map((w) => ({ id: w.id, name: w.name ?? w.id }))}
                pendingReleaseIds={[]}
                tradeLockedWrestlerIds={tradeLockedWrestlerIds}
              />
            )}
              </>
            )}
          </section>

          <section id="sign-free-agent" style={{ marginBottom: 32, scrollMarginTop: 16 }}>
            <h2 style={{ fontSize: "1.1rem", marginBottom: 12 }}>Add free agent</h2>
            <p style={{ fontSize: 14, color: "#666", marginBottom: 12 }}>
              {isSalaryCapLeague
                ? "Browse free agents. To spend money from a drop, use Drop on a roster card first. Nothing is final until you confirm."
                : "Add a wrestler who isn’t on any roster. If your roster is full, drop one to make room. Takes effect immediately (first come, first serve)."}
            </p>
            {!isSalaryCapLeague && tradeLockedWrestlerIds.length > 0 && rosterRules && rosterWrestlers.length >= rosterRules.rosterSize && (
              <p style={{ fontSize: 13, color: "#92400e", marginBottom: 10 }}>
                If you need to drop someone to sign a free agent, you can’t choose wrestlers that are tied to a pending
                trade (see note under Drop wrestler).
              </p>
            )}
            {isSalaryCapLeague ? (
              <SalaryCapFreeAgentPicker
                leagueSlug={slug}
                myRosterWrestlers={rosterWrestlers}
                rosterSize={rosterRules?.rosterSize ?? SALARY_CAP_MAX_ROSTER_SIZE}
                tradeLockedWrestlerIds={tradeLockedWrestlerIds}
                initialWrestlerId={addFa}
              />
            ) : (
              <LeagueFreeAgentPicker
                leagueSlug={slug}
                myRosterWrestlers={rosterWrestlers}
                rosterSize={rosterRules?.rosterSize ?? 0}
                tradeLockedWrestlerIds={tradeLockedWrestlerIds}
                initialWrestlerId={addFa}
              />
            )}
          </section>
        </>
      )}

      {!isSalaryCapLeague && tradesForMe.length > 0 && (
        <section
          style={{
            marginBottom: 32,
            padding: 16,
            borderRadius: 16,
            background: "linear-gradient(180deg, rgba(34,197,94,0.16) 0%, rgba(34,197,94,0.06) 100%)",
            border: "1px solid rgba(34,197,94,0.35)",
          }}
        >
          <h2
            style={{
              fontSize: "1.1rem",
              marginBottom: 12,
              color: "rgba(16,185,129,1)",
            }}
          >
            Trade proposals for you
          </h2>
          <ul style={{ listStyle: "none", padding: 0, margin: 0 }}>
            {tradesForMe.map((p) => (
              <li
                key={p.id}
                style={{
                  padding: "12px 0",
                  borderBottom: "1px solid #eee",
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  flexWrap: "wrap",
                }}
              >
                <span>
                  {factionDisplayName(memberByUserId[p.from_user_id], "Unknown")} offers: you give{" "}
                  {p.items
                    .filter((i) => i.direction === "receive")
                    .map((i) => wrestlerNamesMap[i.wrestler_id] ?? i.wrestler_id)
                    .join(", ")}{" "}
                  and receive{" "}
                  {p.items
                    .filter((i) => i.direction === "give")
                    .map((i) => wrestlerNamesMap[i.wrestler_id] ?? i.wrestler_id)
                    .join(", ")}
                </span>
                {(() => {
                  const rosterRules = getRosterRulesForLeague(
                    members.length,
                    league.season_slug ?? null,
                    leagueIncludesNxt(league),
                    league.league_type ?? null,
                    league.slug
                  );
                  const myRosterIds = (rosters[currentUser.id] ?? []).map((e) => e.wrestler_id);
                  const giveCount = p.items.filter((i) => i.direction === "give").length; // recipient receives
                  const receiveCount = p.items.filter((i) => i.direction === "receive").length; // recipient gives
                  const delta = giveCount - receiveCount;
                  const rosterSize = rosterRules?.rosterSize ?? myRosterIds.length;
                  const requiredDropCount = Math.max(0, myRosterIds.length + delta - rosterSize);
                  const outgoing = new Set(p.items.filter((i) => i.direction === "receive").map((i) => i.wrestler_id));
                  const dropChoices = myRosterIds
                    .filter((id) => !outgoing.has(id))
                    .map((id) => ({ id, name: wrestlerNamesMap[id] ?? id }));
                  return (
                    <TradeProposalRespond
                      leagueSlug={slug}
                      proposalId={p.id}
                      proposalFromUserId={p.from_user_id}
                      requiredDropCount={requiredDropCount}
                      dropChoices={dropChoices}
                    />
                  );
                })()}
              </li>
            ))}
          </ul>
        </section>
      )}

      {isOwnTeam && !isSalaryCapLeague && tradeProposals.filter((p) => p.from_user_id === currentUser.id).length > 0 && (
        <section>
          <h2 style={{ fontSize: "1.1rem", marginBottom: 12 }}>Your trade proposals</h2>
          <ul style={{ listStyle: "none", padding: 0, margin: 0, fontSize: 14 }}>
            {tradeProposals
              .filter((p) => p.from_user_id === currentUser.id)
              .map((p) => (
                <li key={p.id} style={{ padding: "8px 0", color: "#666", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <span>
                    Trade to {factionDisplayName(memberByUserId[p.to_user_id], "another manager")}:{" "}
                    {p.status === "pending" && "Pending"}
                    {p.status === "cancelled" && "Cancelled"}
                    {p.status === "expired" && "Expired"}
                    {p.status === "rejected" && "Cancelled"}
                    {p.status === "awaiting_gm_approval" && "Accepted — awaiting GM approval"}
                    {p.status === "gm_approved" && "Approved"}
                    {p.status === "gm_rejected" && "Rejected by GM"}
                    {p.status === "accepted" && "Completed"}
                    {!["pending", "cancelled", "expired", "rejected", "awaiting_gm_approval", "gm_approved", "gm_rejected", "accepted"].includes(p.status) && p.status}
                    {(() => {
                      const dropIds = (p.to_user_drop_ids ?? []).map((x) => String(x).trim()).filter(Boolean);
                      if (dropIds.length === 0) return null;
                      const toName = factionDisplayName(memberByUserId[p.to_user_id], "Recipient");
                      const line = formatRecipientRosterCutsLine(
                        toName,
                        dropIds.map((id) => wrestlerNamesMap[id] ?? id)
                      );
                      return line ? (
                        <span style={{ display: "block", marginTop: 4, fontSize: 12, color: "#64748b" }}>{line}</span>
                      ) : null;
                    })()}
                  </span>
                  {p.status === "pending" && (
                    <CancelTradeButton leagueSlug={slug} proposalId={p.id} />
                  )}
                </li>
              ))}
          </ul>
        </section>
      )}
    </main>
  );
}
