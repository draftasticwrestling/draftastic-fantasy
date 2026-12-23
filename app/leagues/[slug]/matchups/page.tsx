import Link from "next/link";
import { notFound } from "next/navigation";
import { getServerAuth } from "@/lib/supabase/serverAuth";
import {
  getEffectiveLeagueStartDate,
  getLeagueBySlug,
  getLeagueMembers,
  getRostersForLeague,
  getRostersForLeagueForWeek,
  type LeagueMember,
  type LeagueRosterEntry,
} from "@/lib/leagues";
import { salaryCapHeadToHeadBreaksTiesWithSeasonPoints } from "@/lib/beatTheFoundersLeague";
import { leagueUsesHeadToHeadRecords } from "@/lib/leagueStructure";
import {
  getLeagueWeeklyMatchups,
  leagueUsesOwnerMatchupBonuses,
  getXpSeededMemberUserIds,
  getScheduledMatchupsForWeek,
  getWeeksInRange,
  getCurrentWeekStart,
  getSundayOfWeek,
  getPointsByOwnerByWrestlerForWeek,
  getMonthlyBeltBySlugForWeek,
  type MatchupTitleHoldForWeek,
  getPointsByOwnerForLeagueWithBonuses,
  computeMatchupWltByUserId,
  type MatchupWlt,
  leagueHasH2HPlayoffSchedule,
  playoffsUnlocked,
  playoffWeekLabel,
  playoffRoundsForLeague,
  getPlayoffBracket,
} from "@/lib/leagueMatchups";
import { getMatchupWrestlerChampionTitleLineBySlug } from "@/lib/matchupWrestlerCurrentTitles";
import { sumMonthlyBeltPointsForStint } from "@/lib/scoring/rosterStintEventPoints";
import {
  rosterStintActiveForMonthEndBelt,
  rosterStintActiveForWeeklyBeltHold,
} from "@/lib/scoring/rosterStintEventWindow";
import { formatMatchupTotalPts } from "@/lib/formatMatchupTotalPts";
import { factionDisplayName } from "@/lib/factionName";
import { matchupReleasedThisWeekLabel, matchupRosterTransactionLines } from "@/lib/formatRosterMovePt";
import { sortMatchupRosterRowsByWeekPointsDesc } from "@/lib/sortMatchupRosterRowsByWeekPoints";
import { MatchupOwnerAvatarRing } from "./MatchupOwnerHeading";
import { MatchupMobileH2hMasthead, type MatchupMobileRosterRow } from "./MatchupMobileH2h";
import { MatchupMobileH2hCollapsible } from "./MatchupMobileH2hCollapsible";
import { MatchupWeekSelector } from "./MatchupWeekSelector";
import { PlayoffBracketView } from "./PlayoffBracketView";
import { HistoryBackLink } from "@/app/components/HistoryBackButton";
import { loadMultiplierWeekUi, MultiplierLeagueWeekSection } from "./MultiplierLeagueWeekSection";
import { MultiplierPickBox, MultiplierPickProvider, MultiplierPickStatus } from "./MultiplierPickControls";
import { MultiplierAvailability } from "./MultiplierAvailability";
import { MultiplierLockedMarks } from "./MultiplierLockedMarks";
import { blockedWrestlerIdsByOwner, leagueUsesMultipliers, multiplierBonusByOwnerWrestler } from "@/lib/multiplierLeague";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ week?: string; view?: string }>;
};

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props) {
  try {
    const { slug } = await params;
    const league = await getLeagueBySlug(slug);
    if (!league) return { title: "Matchups — Draftastic Fantasy" };
    return {
      title: `Matchups — ${league.name} — Draftastic Fantasy`,
      description: `Head-to-head weekly matchups and Draftastic Championship for ${league.name}`,
    };
  } catch {
    return { title: "Matchups — Draftastic Fantasy" };
  }
}

type ScoreboardRosterRowLike = {
  wrestlerId?: string;
  name: string;
  points: number;
  eventPts: number;
  monthlyPts: number;
  multiplierBonusPts?: number;
  txnLines: string[];
  championTitles?: string | null;
  /** M/D when this wrestler was released during the selected week. */
  releasedLabel?: string | null;
};

function titleHoldPointsForRosterEntry(
  hold: MatchupTitleHoldForWeek,
  userId: string,
  entry: LeagueRosterEntry,
  displayName: string | undefined
): number {
  if (!hold.lockYmd) return 0;
  const stint = {
    user_id: userId,
    wrestler_id: entry.wrestler_id,
    contract: entry.contract,
    acquired_at: String(entry.acquired_at ?? "").slice(0, 10),
    released_at: entry.released_at ? String(entry.released_at).slice(0, 10) : null,
    acquired_at_ts: entry.acquired_at_ts ?? null,
    released_at_ts: entry.released_at_ts ?? null,
  };
  const active = hold.weekly
    ? rosterStintActiveForWeeklyBeltHold({
        stint,
        weekEndYmd: hold.lockYmd,
        useBroadcastStart: hold.useBroadcastStart,
        broadcastStartMs: hold.broadcastStartMs ?? undefined,
      })
    : rosterStintActiveForMonthEndBelt({
        stint,
        monthEndYmd: hold.lockYmd,
        useBroadcastStart: hold.useBroadcastStart,
      });
  if (!active) return 0;
  return sumMonthlyBeltPointsForStint(hold.bySlug, entry.wrestler_id, displayName, hold.lockYmd);
}

function scoreboardRowsToMobileLineup(rows: ScoreboardRosterRowLike[]): MatchupMobileRosterRow[] {
  return rows.map((r, i) => ({
    slot: i + 1,
    wrestlerId: r.wrestlerId ?? "",
    name: r.name,
    points: r.points,
    eventPts: r.eventPts,
    monthlyPts: r.monthlyPts,
    multiplierBonusPts: r.multiplierBonusPts ?? 0,
    txnLines: r.txnLines,
    championTitles: r.championTitles ?? null,
    releasedLabel: r.releasedLabel ?? null,
  }));
}

function formatWeekRangeShort(weekStart: string, weekEnd: string): string {
  const fmt = (s: string) => {
    const d = new Date(s + "T12:00:00Z");
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };
  return `${fmt(weekStart)} – ${fmt(weekEnd)}`;
}

function ScoreHeaderCell({
  t,
  isWinner,
}: {
  t: {
    label: string;
    total: number;
    userId: string;
    member?: LeagueMember | null;
    eventPts?: number;
    winBonus?: number;
    beltBonus?: number;
  };
  isWinner: boolean;
}) {
  const { eventPts = 0, winBonus = 0, beltBonus = 0 } = t;
  const showBreakdown = isWinner;
  const parts: string[] = [];
  if (showBreakdown) parts.push(`${eventPts} event`);
  if (showBreakdown && winBonus > 0) parts.push(`+${winBonus} win`);
  if (showBreakdown && beltBonus > 0) parts.push(`+${beltBonus} belt`);
  const bonusLine = parts.join(" · ");
  const m = t.member ?? null;
  return (
    <td
      className="matchups-score-header"
      style={{
        padding: "14px 12px",
        background: isWinner ? "var(--color-success-bg)" : "var(--color-bg-elevated)",
        borderLeft: "1px solid var(--color-border)",
        textAlign: "center",
        verticalAlign: "middle",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 6,
          minWidth: 0,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 8,
            minWidth: 0,
          }}
        >
          <MatchupOwnerAvatarRing member={m} size={48} />
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              flexWrap: "wrap",
              gap: 6,
              fontWeight: 700,
              fontSize: 15,
              color: "var(--color-text)",
              minWidth: 0,
            }}
          >
            <span>{t.label}</span>
            {isWinner && (
              <span style={{ fontSize: 11, fontWeight: 700, color: "var(--color-success-muted)" }}>W</span>
            )}
          </div>
        </div>
        <div style={{ fontSize: "1.5rem", fontWeight: 800, color: "var(--color-red)", lineHeight: 1.2 }}>
          {formatMatchupTotalPts(t.total)}
        </div>
        {showBreakdown && bonusLine && (
          <div style={{ fontSize: 11, color: "var(--color-text-muted)", maxWidth: "100%" }}>{bonusLine}</div>
        )}
      </div>
    </td>
  );
}

function RosterCell({
  row,
  borderLeft,
  leagueSlug,
  align,
  droppedGroupStart = false,
  pickControl,
  availability,
}: {
  row?:
    | {
        name: string;
        points: number;
        eventPts?: number;
        monthlyPts?: number;
        multiplierBonusPts?: number;
        wrestlerId?: string;
        txnLines?: string[];
        championTitles?: string | null;
        releasedLabel?: string | null;
      }
    | undefined;
  borderLeft?: boolean;
  leagueSlug?: string;
  /** Left: name left, points right (toward center). Right: points left, name right. */
  align: "left" | "right";
  /** First wrestler in this column who was released during the week. */
  droppedGroupStart?: boolean;
  pickControl?: React.ReactNode;
  availability?: React.ReactNode;
}) {
  const name = row?.name ?? "—";
  const wrestlerId = row?.wrestlerId;
  const pts = row?.points ?? 0;
  const monthlyPts = row?.monthlyPts ?? 0;
  const eventPts = row?.eventPts ?? (pts - monthlyPts);
  const multiplierBonusPts = row?.multiplierBonusPts ?? 0;
  const txnLines = row?.txnLines ?? [];
  const releasedLabel = row?.releasedLabel?.trim() || null;
  const releaseTitle = releasedLabel
    ? `Released ${releasedLabel}. Points shown are only from shows while they were on this roster.`
    : undefined;
  const ptsDisplay =
    wrestlerId != null && wrestlerId !== ""
      ? pts > 0
        ? monthlyPts > 0
          ? `+${eventPts} + ${monthlyPts} belt`
          : `+${pts}`
        : "0"
      : null;
  const nameNode = wrestlerId && leagueSlug ? (
    <Link
      href={`/wrestlers/${encodeURIComponent(wrestlerId)}?league=${encodeURIComponent(leagueSlug)}`}
      className="app-link matchups-roster-name"
      style={{
        whiteSpace: "nowrap",
        fontWeight: 500,
        color: releasedLabel ? "var(--color-text-muted)" : undefined,
      }}
    >
      {name}
    </Link>
  ) : (
    <span className="matchups-roster-name" style={{ whiteSpace: "nowrap" }}>
      {name}
    </span>
  );
  const releaseMark = releasedLabel ? (
    <span className="matchup-release-mark" title={releaseTitle}>
      R {releasedLabel}
    </span>
  ) : null;

  const nameBlock = (
    <div style={{ minWidth: 0, textAlign: align === "right" ? "right" : "left" }}>
      {droppedGroupStart ? (
        <div className="matchup-dropped-rule" role="separator">
          <span>Dropped</span>
        </div>
      ) : null}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "baseline",
          gap: "4px 6px",
          justifyContent: align === "right" ? "flex-end" : "flex-start",
        }}
      >
        {nameNode}
        {releaseMark}
      </div>
      {availability ? <div style={{ marginTop: 2 }}>{availability}</div> : null}
      {row?.championTitles ? (
        <div
          className="matchups-roster-champion-titles"
          style={{
            fontSize: 10,
            fontWeight: 500,
            color: "#b8860b",
            marginTop: 2,
            lineHeight: 1.35,
            whiteSpace: "normal",
          }}
        >
          {row.championTitles}
        </div>
      ) : null}
      {txnLines.length > 0 && (
        <div
          style={{
            fontSize: 10,
            color: "var(--color-text-muted)",
            marginTop: 3,
            lineHeight: 1.35,
          }}
        >
          {txnLines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}
    </div>
  );

  const ptsNode =
    ptsDisplay != null ? (
      <span
        style={{
          display: "inline-flex",
          alignItems: "baseline",
          gap: 4,
          flexShrink: 0,
          lineHeight: 1.25,
        }}
      >
        <span
          style={{
            fontSize: 12,
            fontWeight: 600,
            color: "var(--color-red)",
          }}
        >
          {ptsDisplay}
        </span>
        {multiplierBonusPts > 0 ? (
          <span className="multiplier-bonus-pts" title="2x bonus points">
            +{multiplierBonusPts}
          </span>
        ) : null}
      </span>
    ) : null;

  return (
    <td
      className="matchups-roster-cell"
      style={{
        padding: "6px 12px",
        borderLeft: borderLeft ? "1px solid var(--color-border)" : undefined,
        color: row?.name && row.name !== "—" ? "var(--color-text)" : "var(--color-text-muted)",
        verticalAlign: "top",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: align === "right" ? "flex-end" : "flex-start",
          gap: 4,
          width: "100%",
        }}
      >
        {nameBlock}
        {pickControl || ptsNode ? (
          <div
            className="matchups-roster-pick-pts"
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              width: "100%",
              flexDirection: align === "right" ? "row-reverse" : "row",
            }}
          >
            {pickControl ?? <span />}
            {ptsNode}
          </div>
        ) : null}
      </div>
    </td>
  );
}


export default async function LeagueMatchupsPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const { week: weekParam, view: viewParam } = await searchParams;
  const league = await getLeagueBySlug(slug);
  if (!league) notFound();

  const leagueStart = getEffectiveLeagueStartDate(league);
  const leagueEnd = league.end_date ?? "";
  const ownerBonusRules = leagueUsesOwnerMatchupBonuses(league.league_type ?? null);

  const { supabase, user } = await getServerAuth();
  const [members, matchups] = await Promise.all([
    getLeagueMembers(league.id),
    getLeagueWeeklyMatchups(league.id),
  ]);
  const seededMemberUserIds = await getXpSeededMemberUserIds(
    members.map((m) => m.user_id),
    supabase
  );
  const isMember = user && members.some((m) => m.user_id === user.id);
  if (!isMember) notFound();

  const memberByUserId = Object.fromEntries(members.map((m) => [m.user_id, m]));
  const teamLabel = (m: { team_name?: string | null; display_name?: string | null }) =>
    factionDisplayName(m, "Unknown");

  const weeks = leagueStart && leagueEnd ? getWeeksInRange(leagueStart, leagueEnd) : [];
  const currentWeek = getCurrentWeekStart(leagueStart, leagueEnd);
  const selectedWeekStart =
    weekParam && weeks.includes(weekParam)
      ? weekParam
      : currentWeek && weeks.includes(currentWeek)
        ? currentWeek
        : weeks[0] ?? null;

  const hasPlayoffSchedule = leagueHasH2HPlayoffSchedule({
    memberCount: members.length,
    weekCount: weeks.length,
    maxTeams: league.max_teams ?? null,
    draftStatus: league.draft_status ?? null,
    leagueSlug: league.slug,
  });
  const arePlayoffsUnlocked =
    hasPlayoffSchedule &&
    playoffsUnlocked({
      weekStarts: weeks,
      size: members.length,
      weeklyResults: matchups,
      leagueSlug: league.slug,
    });
  const view = viewParam === "bracket" && hasPlayoffSchedule ? "bracket" : "matchups";
  const matchupsHref =
    selectedWeekStart != null
      ? `/leagues/${slug}/matchups?week=${encodeURIComponent(selectedWeekStart)}`
      : `/leagues/${slug}/matchups`;
  const bracketHref = `/leagues/${slug}/matchups?view=bracket`;

  const weekOptions = weeks.map((ws, idx) => ({
    weekStart: ws,
    weekEnd: getSundayOfWeek(ws),
    label: formatWeekRangeShort(ws, getSundayOfWeek(ws)),
    weekNumber: idx + 1,
    roundLabel: hasPlayoffSchedule
      ? playoffWeekLabel(idx + 1, weeks.length, members.length, league.slug)
      : null,
  }));
  const selectedWeekOption = weekOptions.find((w) => w.weekStart === selectedWeekStart);
  const matchupCenterLabel = selectedWeekOption
    ? (selectedWeekOption.roundLabel ?? `Matchup ${selectedWeekOption.weekNumber}`)
    : null;

  if (view === "bracket") {
    const bracket = arePlayoffsUnlocked
      ? getPlayoffBracket({
          weekStarts: weeks,
          memberUserIds: members.map((m) => m.user_id),
          seededMemberUserIds,
          maxTeams: league.max_teams ?? null,
          draftStatus: league.draft_status ?? null,
          weeklyResults: matchups,
          breakTiedWeeksWithSeasonPoints: salaryCapHeadToHeadBreaksTiesWithSeasonPoints(
            league.league_type,
            league.slug
          ),
          leagueSlug: league.slug,
        })
      : null;
    const playoffRounds = playoffRoundsForLeague(members.length, league.slug);
    const firstPlayoffWeekIdx = Math.max(1, weeks.length - playoffRounds);
    const playoffMonday = weeks[firstPlayoffWeekIdx];

    return (
      <main
        className="app-page matchups-page playoffs-page"
        style={{ maxWidth: 1100, fontSize: 16, lineHeight: 1.5 }}
      >
        <p style={{ marginBottom: 24 }}>
          <HistoryBackLink fallbackHref={`/leagues/${slug}`} className="app-link">← Back</HistoryBackLink>
        </p>

        <nav
          aria-label="Matchups view"
          style={{
            display: "inline-flex",
            border: "1px solid var(--color-border)",
            borderRadius: 8,
            overflow: "hidden",
            marginBottom: 16,
          }}
        >
          <Link
            href={matchupsHref}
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
            Matchups
          </Link>
          <Link
            href={bracketHref}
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
            aria-current="page"
          >
            Bracket
          </Link>
        </nav>

        <h1 style={{ fontSize: "1.5rem", marginBottom: 8, color: "var(--color-text)", fontWeight: 700 }}>
          Playoff bracket
        </h1>

        {!arePlayoffsUnlocked || !bracket ? (
          <p className="playoffs-page__empty">
            The playoff bracket unlocks once the regular season is complete
            {playoffMonday
              ? ` (playoffs begin the week of ${new Date(playoffMonday + "T12:00:00Z").toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })})`
              : ""}
            .
          </p>
        ) : (
          <>
            <p className="playoffs-page__blurb">
              Seeds are set by regular-season record (then points). Championship and placement games
              update as each playoff week completes.
            </p>
            <PlayoffBracketView slug={slug} bracket={bracket} memberByUserId={memberByUserId} />
          </>
        )}
      </main>
    );
  }

  let pointsByOwnerByWrestler: Record<string, Record<string, number>> = {};
  let wrestlerNames: Record<string, string> = {};
  let rosters: Awaited<ReturnType<typeof getRostersForLeague>> = {};
  let titleHold: MatchupTitleHoldForWeek = {
    bySlug: {},
    lockYmd: null,
    useBroadcastStart: false,
    broadcastStartMs: null,
    weekly: false,
  };
  let beltWeekEndSunday: string | null = null;
  let championTitleByWrestlerId: Record<string, string | null> = {};
  let seasonPointsByUserId: Record<string, number> = {};
  let wrestlerMeta: Record<string, { image_url?: string | null; brand?: string | null }> = {};
  if (selectedWeekStart) {
    const [pts, weekRosters, monthlyBelt, seasonPts] = await Promise.all([
      getPointsByOwnerByWrestlerForWeek(league.id, selectedWeekStart),
      getRostersForLeagueForWeek(league.id, selectedWeekStart),
      getMonthlyBeltBySlugForWeek(league.id, selectedWeekStart),
      getPointsByOwnerForLeagueWithBonuses(league.id),
    ]);
    const wrestlerIds = [
      ...new Set(
        Object.values(weekRosters)
          .flat()
          .map((e) => e.wrestler_id)
      ),
    ];
    const wr =
      wrestlerIds.length > 0
        ? await supabase.from("wrestlers").select("id, name, image_url, brand").in("id", wrestlerIds)
        : { data: [] as { id: string; name: string | null; image_url?: string | null; brand?: string | null }[] };
    pointsByOwnerByWrestler = pts;
    titleHold = monthlyBelt;
    beltWeekEndSunday = getSundayOfWeek(selectedWeekStart);
    wrestlerNames = Object.fromEntries(
      ((wr.data ?? []) as { id: string; name: string | null }[]).map((w) => [w.id, w.name ?? w.id])
    );
    wrestlerMeta = Object.fromEntries(
      ((wr.data ?? []) as { id: string; image_url?: string | null; brand?: string | null }[]).map((w) => [
        w.id,
        { image_url: w.image_url ?? null, brand: w.brand ?? null },
      ])
    );
    championTitleByWrestlerId = await getMatchupWrestlerChampionTitleLineBySlug(wrestlerIds, wrestlerNames);
    rosters = weekRosters;
    seasonPointsByUserId = seasonPts;
  } else {
    rosters = await getRostersForLeague(league.id);
  }

  const memberUserIds = members.map((m) => m.user_id);
  const showHeadToHeadRecord = leagueUsesHeadToHeadRecords(league.league_type);
  const recordByUserId: Record<string, MatchupWlt> = showHeadToHeadRecord
    ? computeMatchupWltByUserId(league.league_type ?? null, memberUserIds, matchups, {
        matchupResolver: (week) =>
          getScheduledMatchupsForWeek({
            weekStart: week.weekStart,
            weekStarts: weeks,
            memberUserIds,
            seededMemberUserIds,
            maxTeams: league.max_teams ?? null,
            draftStatus: league.draft_status ?? null,
            weeklyResults: matchups,
            breakTiedWeeksWithSeasonPoints: salaryCapHeadToHeadBreaksTiesWithSeasonPoints(
              league.league_type,
              league.slug
            ),
            leagueSlug: league.slug,
          }),
        breakTiedWeeksWithSeasonPoints: salaryCapHeadToHeadBreaksTiesWithSeasonPoints(
          league.league_type,
          league.slug
        ),
      })
    : {};

  const matchupForWeek = selectedWeekStart
    ? matchups.find((m) => m.weekStart === selectedWeekStart)
    : null;
  const scheduledWeekMatchups =
    selectedWeekStart && members.length >= 3
      ? getScheduledMatchupsForWeek({
          weekStart: selectedWeekStart,
          weekStarts: weeks,
          memberUserIds: members.map((m) => m.user_id),
          seededMemberUserIds,
          maxTeams: league.max_teams ?? null,
          draftStatus: league.draft_status ?? null,
          weeklyResults: matchups,
          breakTiedWeeksWithSeasonPoints: salaryCapHeadToHeadBreaksTiesWithSeasonPoints(
            league.league_type,
            league.slug
          ),
          leagueSlug: league.slug,
        })
      : [];
  const viewerUserId = user?.id ?? null;
  const multiplierUi =
    leagueUsesMultipliers(league.slug) && selectedWeekStart && user
      ? await loadMultiplierWeekUi({
          league,
          userId: user.id,
          weekStart: selectedWeekStart,
          weeks,
          members,
          memberByUserId,
          matchups,
          seededMemberUserIds,
          rosters,
          wrestlerNames,
        })
      : null;
  const multiplierOpponentIdsByUser = Object.fromEntries(
    scheduledWeekMatchups.flatMap((game) =>
      game.userIds.map((id) => [id, game.userIds.filter((other) => other !== id)])
    )
  );
  const multiplierBonusByOwner =
    multiplierUi?.locked
      ? multiplierBonusByOwnerWrestler({
          pointsByOwnerByWrestler,
          picks: multiplierUi.lockedPicks,
          opponentIdsByUser: multiplierOpponentIdsByUser,
        })
      : {};
  const blockedByOwner =
    multiplierUi?.locked
      ? blockedWrestlerIdsByOwner({
          picks: multiplierUi.lockedPicks,
          opponentIdsByUser: multiplierOpponentIdsByUser,
          ownerWrestlerIds: Object.fromEntries(
            Object.entries(rosters).map(([userId, entries]) => [
              userId,
              entries.map((entry) => entry.wrestler_id),
            ])
          ),
        })
      : {};
  const weekMatchups = viewerUserId
    ? [...scheduledWeekMatchups]
        .sort((a, b) => {
          const aMine = a.userIds.includes(viewerUserId) ? 0 : 1;
          const bMine = b.userIds.includes(viewerUserId) ? 0 : 1;
          return aMine - bMine;
        })
        .map((mu) => {
          if (mu.type !== "h2h" || mu.userIds[0] === viewerUserId || !mu.userIds.includes(viewerUserId)) {
            return mu;
          }
          return { ...mu, userIds: [viewerUserId, mu.userIds.find((id) => id !== viewerUserId)!] };
        })
    : scheduledWeekMatchups;

  function totalForUser(userId: string): number {
    if (!matchupForWeek) return 0;
    const eventPts = matchupForWeek.pointsByUserId[userId] ?? 0;
    const winBonus = ownerBonusRules && matchupForWeek.winnerUserId === userId ? 15 : 0;
    const beltBonus =
      ownerBonusRules && matchupForWeek.beltHolderUserId === userId
        ? matchupForWeek.beltRetained
          ? 4
          : 5
        : 0;
    return eventPts + winBonus + beltBonus;
  }

  return (
    <main className="app-page matchups-page" style={{ maxWidth: 720, fontSize: 16, lineHeight: 1.5 }}>
      <p style={{ marginBottom: 24 }}>
        <HistoryBackLink fallbackHref={`/leagues/${slug}`} className="app-link">← Back</HistoryBackLink>
      </p>

      {arePlayoffsUnlocked ? (
        <nav
          aria-label="Matchups view"
          style={{
            display: "inline-flex",
            border: "1px solid var(--color-border)",
            borderRadius: 8,
            overflow: "hidden",
            marginBottom: 16,
          }}
        >
          <Link
            href={matchupsHref}
            style={{
              padding: "8px 12px",
              textDecoration: "none",
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
              color: "#fff",
              background: "#111",
            }}
            aria-current="page"
          >
            Matchups
          </Link>
          <Link
            href={bracketHref}
            style={{
              padding: "8px 12px",
              textDecoration: "none",
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: "0.04em",
              textTransform: "uppercase",
              color: "var(--color-text)",
              background: "var(--color-bg-surface)",
              borderLeft: "1px solid var(--color-border)",
            }}
          >
            Bracket
          </Link>
        </nav>
      ) : null}

      <div className="matchups-page__toolbar">
        <h1 style={{ fontSize: "1.5rem", margin: 0, color: "var(--color-text)", fontWeight: 700 }}>
          Scoreboard
        </h1>
        {weekOptions.length > 0 && selectedWeekStart && (
          <MatchupWeekSelector
            weeks={weekOptions}
            selectedWeekStart={selectedWeekStart}
            slug={slug}
          />
        )}
      </div>
      <p className="matchups-rules-blurb" style={{ color: "var(--color-text-muted)", marginBottom: 24, fontSize: 14 }}>
        {ownerBonusRules ? (
          <>
            Each week (Monday–Sunday) teams face off. Most event points wins the matchup and gets{" "}
            <strong>+15 pts</strong>. Draftastic Championship: <strong>+5</strong> to win the belt,{" "}
            <strong>+4</strong> to retain.
            {leagueUsesMultipliers(league.slug)
              ? " A 2x doubles that wrestler's event points for the week. A block keeps that wrestler from earning any points that week."
              : ""}
          </>
        ) : (
          <>
            Each week (Monday–Sunday) teams face off. Weekly matchups use event points plus title-hold points, and
            standings are based on win-loss-draw record.
            {leagueUsesMultipliers(league.slug)
              ? " A 2x doubles that wrestler's event points for the week. A block keeps that wrestler from earning any points that week."
              : ""}
          </>
        )}
      </p>

      {matchups.length === 0 ? (
        <p style={{ color: "var(--color-text-muted)" }}>
          No weeks in the league date range yet. Set draft date and end date for the league.
        </p>
      ) : !selectedWeekStart ? (
        <p style={{ color: "var(--color-text-muted)" }}>Select a week above.</p>
      ) : (
        <div className="scoreboard-cards" style={{ display: "flex", flexDirection: "column", gap: 24 }}>
          {multiplierUi?.locked ? (
            <p className="multiplier-pick-status">Picks are locked for this week. 2x and Blocked marks show on the rosters. A blocked wrestler earns no points this week.</p>
          ) : null}
          {weekMatchups.map((mu) => {
            const teamData = mu.userIds.map((uid) => {
              const eventPts = matchupForWeek?.pointsByUserId[uid] ?? 0;
              const winBonus =
                ownerBonusRules && matchupForWeek?.winnerUserId === uid ? (matchupForWeek?.weeklyWinPoints ?? 15) : 0;
              const beltBonus =
                ownerBonusRules && matchupForWeek?.beltHolderUserId === uid
                  ? (matchupForWeek?.beltRetained ? matchupForWeek?.beltPoints ?? 4 : matchupForWeek?.beltPoints ?? 5)
                  : 0;
              return {
                userId: uid,
                member: memberByUserId[uid] ?? null,
                label: teamLabel(memberByUserId[uid] ?? {}),
                total: totalForUser(uid),
                eventPts,
                winBonus,
                beltBonus,
              };
            });
            const isWinner = (uid: string) => matchupForWeek?.winnerUserId === uid;

            type ScoreboardRosterRow = {
              wrestlerId?: string;
              name: string;
              points: number;
              eventPts: number;
              monthlyPts: number;
              multiplierBonusPts: number;
              txnLines: string[];
              championTitles?: string | null;
              releasedLabel?: string | null;
              releasedThisWeek?: boolean;
            };
            const rosterByTeam: ScoreboardRosterRow[][] = teamData.map((t) => {
              const entries = rosters[t.userId] ?? [];
              const byWrestler = pointsByOwnerByWrestler[t.userId] ?? {};
              return entries.map((e): ScoreboardRosterRow => {
                const blocked = Boolean(blockedByOwner[t.userId]?.has(e.wrestler_id));
                const eventPts = blocked ? 0 : (byWrestler[e.wrestler_id] ?? 0);
                const monthlyPts = blocked
                  ? 0
                  : titleHoldPointsForRosterEntry(
                      titleHold,
                      t.userId,
                      e,
                      wrestlerNames[e.wrestler_id]
                    );
                const releasedLabel =
                  selectedWeekStart && beltWeekEndSunday
                    ? matchupReleasedThisWeekLabel(selectedWeekStart, beltWeekEndSunday, e)
                    : null;
                const txnLines =
                  selectedWeekStart && beltWeekEndSunday
                    ? matchupRosterTransactionLines(selectedWeekStart, beltWeekEndSunday, e)
                    : [];
                return {
                  wrestlerId: e.wrestler_id,
                  name: wrestlerNames[e.wrestler_id] ?? e.wrestler_id,
                  points: eventPts + monthlyPts,
                  eventPts,
                  monthlyPts,
                  multiplierBonusPts: blocked ? 0 : (multiplierBonusByOwner[t.userId]?.[e.wrestler_id] ?? 0),
                  txnLines,
                  championTitles: championTitleByWrestlerId[e.wrestler_id] ?? null,
                  releasedLabel,
                  releasedThisWeek: Boolean(releasedLabel),
                };
              });
            });
            const rowCount = Math.max(0, ...rosterByTeam.map((rows) => rows.length));
            while (rosterByTeam.some((rows) => rows.length < rowCount)) {
              rosterByTeam.forEach((rows) => {
                if (rows.length < rowCount)
                  rows.push({
                    name: "—",
                    points: 0,
                    eventPts: 0,
                    monthlyPts: 0,
                    multiplierBonusPts: 0,
                    txnLines: [],
                    championTitles: null,
                    releasedLabel: null,
                  });
              });
            }
            const rosterByTeamSorted = rosterByTeam.map((rows) => sortMatchupRosterRowsByWeekPointsDesc(rows));
            const cardShellStyle = {
              border: "1px solid var(--color-border)",
              borderRadius: "var(--radius-lg)",
              background: "var(--color-bg-card)",
              boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
              overflow: "hidden" as const,
            };
            const h2hReady = mu.type === "h2h" && teamData[0] && teamData[1];
            const mobileRowsLeft = h2hReady ? scoreboardRowsToMobileLineup(rosterByTeamSorted[0] ?? []) : [];
            const mobileRowsRight = h2hReady ? scoreboardRowsToMobileLineup(rosterByTeamSorted[1] ?? []) : [];

            const scoreboardTable = (
              <table
                className="matchups-scoreboard-table"
                style={{
                  width: "100%",
                  borderCollapse: "collapse",
                  fontSize: 13,
                  tableLayout: "fixed",
                }}
              >
                <colgroup>
                  <col style={{ width: 40 }} />
                  {mu.type === "h2h" ? (
                    <>
                      <col style={{ width: "45%" }} />
                      <col style={{ width: 48 }} />
                      <col style={{ width: "45%" }} />
                      <col style={{ width: 40 }} />
                    </>
                  ) : (
                    <>
                      <col style={{ width: "33.33%" }} />
                      <col style={{ width: "33.33%" }} />
                      <col style={{ width: "33.33%" }} />
                      <col style={{ width: 40 }} />
                    </>
                  )}
                </colgroup>
                {mu.type !== "h2h" ? (
                  <thead>
                    <tr style={{ borderBottom: "1px solid var(--color-border)" }}>
                      <td
                        className="matchups-slot-num"
                        style={{
                          padding: "14px 12px",
                          background: "var(--color-bg-elevated)",
                          borderRight: "1px solid var(--color-border)",
                          verticalAlign: "middle",
                          fontWeight: 600,
                          fontSize: 12,
                          color: "var(--color-text-muted)",
                          textAlign: "center",
                        }}
                      >
                        #
                      </td>
                      {teamData.map((t) => (
                        <ScoreHeaderCell key={t.userId} t={t} isWinner={isWinner(t.userId)} />
                      ))}
                      <td
                        className="matchups-slot-num"
                        style={{
                          padding: "14px 12px",
                          background: "var(--color-bg-elevated)",
                          borderLeft: "1px solid var(--color-border)",
                          verticalAlign: "middle",
                          fontWeight: 600,
                          fontSize: 12,
                          color: "var(--color-text-muted)",
                          textAlign: "center",
                        }}
                      >
                        #
                      </td>
                    </tr>
                  </thead>
                ) : null}
                <tbody>
                  {Array.from({ length: rowCount }, (_, rowIdx) => (
                    <tr
                      key={rowIdx}
                      style={{
                        background: rowIdx % 2 === 0 ? "#fff" : "#f8f9fa",
                        borderTop: "1px solid var(--color-border)",
                      }}
                    >
                      <td
                        className="matchups-slot-num"
                        style={{ padding: "6px 12px", color: "var(--color-text-muted)", borderRight: "1px solid var(--color-border)" }}
                      >
                        {rowIdx + 1}
                      </td>
                      {mu.type === "h2h" ? (
                        <>
                          <RosterCell
                            row={rosterByTeamSorted[0]?.[rowIdx]}
                            borderLeft
                            leagueSlug={slug}
                            align="left"
                            droppedGroupStart={Boolean(rosterByTeamSorted[0]?.[rowIdx]?.releasedLabel) && !rosterByTeamSorted[0]?.[rowIdx - 1]?.releasedLabel}
                            availability={
                              multiplierUi && rosterByTeamSorted[0]?.[rowIdx]?.wrestlerId ? (
                                <MultiplierAvailability uses={multiplierUi.uses[rosterByTeamSorted[0]![rowIdx]!.wrestlerId!]} />
                              ) : null
                            }
                            pickControl={
                              multiplierUi && rosterByTeamSorted[0]?.[rowIdx]?.wrestlerId ? (
                                multiplierUi.locked ? (
                                  <MultiplierLockedMarks
                                    marks={
                                      multiplierUi.lockedMarksByOwner[teamData[0]!.userId]?.[
                                        rosterByTeamSorted[0]![rowIdx]!.wrestlerId!
                                      ]
                                    }
                                  />
                                ) : viewerUserId && mu.userIds.includes(viewerUserId) ? (
                                  <MultiplierPickBox
                                    wrestlerId={rosterByTeamSorted[0]![rowIdx]!.wrestlerId!}
                                    ownerId={teamData[0]!.userId}
                                    wrestlerName={rosterByTeamSorted[0]![rowIdx]!.name}
                                    kind={teamData[0]!.userId === viewerUserId ? "multiply" : "block"}
                                  />
                                ) : null
                              ) : null
                            }
                          />
                          <td
                            className="matchups-vs-cell"
                            aria-hidden
                            style={{ borderLeft: "1px solid var(--color-border)", borderRight: "1px solid var(--color-border)" }}
                          />
                          <RosterCell
                            row={rosterByTeamSorted[1]?.[rowIdx]}
                            borderLeft
                            leagueSlug={slug}
                            align="right"
                            droppedGroupStart={Boolean(rosterByTeamSorted[1]?.[rowIdx]?.releasedLabel) && !rosterByTeamSorted[1]?.[rowIdx - 1]?.releasedLabel}
                            availability={
                              multiplierUi && rosterByTeamSorted[1]?.[rowIdx]?.wrestlerId ? (
                                <MultiplierAvailability uses={multiplierUi.uses[rosterByTeamSorted[1]![rowIdx]!.wrestlerId!]} />
                              ) : null
                            }
                            pickControl={
                              multiplierUi && rosterByTeamSorted[1]?.[rowIdx]?.wrestlerId ? (
                                multiplierUi.locked ? (
                                  <MultiplierLockedMarks
                                    marks={
                                      multiplierUi.lockedMarksByOwner[teamData[1]!.userId]?.[
                                        rosterByTeamSorted[1]![rowIdx]!.wrestlerId!
                                      ]
                                    }
                                  />
                                ) : viewerUserId && mu.userIds.includes(viewerUserId) ? (
                                  <MultiplierPickBox
                                    wrestlerId={rosterByTeamSorted[1]![rowIdx]!.wrestlerId!}
                                    ownerId={teamData[1]!.userId}
                                    wrestlerName={rosterByTeamSorted[1]![rowIdx]!.name}
                                    kind={teamData[1]!.userId === viewerUserId ? "multiply" : "block"}
                                  />
                                ) : null
                              ) : null
                            }
                          />
                        </>
                      ) : (
                        teamData.map((t, colIdx) => (
                          <RosterCell
                            key={t.userId}
                            row={rosterByTeamSorted[colIdx]?.[rowIdx]}
                            borderLeft
                            leagueSlug={slug}
                            align={colIdx === teamData.length - 1 ? "right" : "left"}
                            droppedGroupStart={
                              Boolean(rosterByTeamSorted[colIdx]?.[rowIdx]?.releasedLabel) &&
                              !rosterByTeamSorted[colIdx]?.[rowIdx - 1]?.releasedLabel
                            }
                            availability={
                              multiplierUi && rosterByTeamSorted[colIdx]?.[rowIdx]?.wrestlerId ? (
                                <MultiplierAvailability uses={multiplierUi.uses[rosterByTeamSorted[colIdx]![rowIdx]!.wrestlerId!]} />
                              ) : null
                            }
                            pickControl={
                              multiplierUi && rosterByTeamSorted[colIdx]?.[rowIdx]?.wrestlerId ? (
                                multiplierUi.locked ? (
                                  <MultiplierLockedMarks
                                    marks={
                                      multiplierUi.lockedMarksByOwner[t.userId]?.[
                                        rosterByTeamSorted[colIdx]![rowIdx]!.wrestlerId!
                                      ]
                                    }
                                  />
                                ) : viewerUserId && mu.userIds.includes(viewerUserId) ? (
                                  <MultiplierPickBox
                                    wrestlerId={rosterByTeamSorted[colIdx]![rowIdx]!.wrestlerId!}
                                    ownerId={t.userId}
                                    wrestlerName={rosterByTeamSorted[colIdx]![rowIdx]!.name}
                                    kind={t.userId === viewerUserId ? "multiply" : "block"}
                                  />
                                ) : null
                              ) : null
                            }
                          />
                        ))
                      )}
                      <td
                        className="matchups-slot-num"
                        style={{
                          padding: "6px 12px",
                          color: "var(--color-text-muted)",
                          borderLeft: "1px solid var(--color-border)",
                          textAlign: "center",
                        }}
                      >
                        {rowIdx + 1}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            );

            const viewerMatchup = Boolean(viewerUserId && mu.userIds.includes(viewerUserId) && multiplierUi);
            const matchupCard = (
              <section key={mu.userIds.join("-")} style={{ display: "flex", flexDirection: "column", gap: 0 }}>
                {viewerMatchup && multiplierUi && !multiplierUi.locked ? (
                  <MultiplierPickStatus lockLabel={multiplierUi.lockLabel} />
                ) : null}
                {h2hReady ? (
                  <div className="scoreboard-card scoreboard-card--h2h" style={cardShellStyle}>
                    <div className="matchups-scoreboard-h2h-masthead">
                      <MatchupMobileH2hMasthead
                        centerLabel={matchupCenterLabel}
                        teamA={{
                          userId: teamData[0]!.userId,
                          label: teamData[0]!.label,
                          member: teamData[0]!.member,
                          total: teamData[0]!.total,
                          eventPts: teamData[0]!.eventPts,
                          winBonus: teamData[0]!.winBonus,
                          beltBonus: teamData[0]!.beltBonus,
                          isWinner: isWinner(teamData[0]!.userId),
                          isBeltHolder: matchupForWeek?.beltHolderUserId === teamData[0]!.userId,
                          seasonTotalPts: seasonPointsByUserId[teamData[0]!.userId] ?? 0,
                          record: showHeadToHeadRecord ? (recordByUserId[teamData[0]!.userId] ?? { w: 0, l: 0, t: 0 }) : null,
                        }}
                        teamB={{
                          userId: teamData[1]!.userId,
                          label: teamData[1]!.label,
                          member: teamData[1]!.member,
                          total: teamData[1]!.total,
                          eventPts: teamData[1]!.eventPts,
                          winBonus: teamData[1]!.winBonus,
                          beltBonus: teamData[1]!.beltBonus,
                          isWinner: isWinner(teamData[1]!.userId),
                          isBeltHolder: matchupForWeek?.beltHolderUserId === teamData[1]!.userId,
                          seasonTotalPts: seasonPointsByUserId[teamData[1]!.userId] ?? 0,
                          record: showHeadToHeadRecord ? (recordByUserId[teamData[1]!.userId] ?? { w: 0, l: 0, t: 0 }) : null,
                        }}
                      />
                    </div>
                    <div className="matchup-h2h-mobile-lineup-only">
                      <MatchupMobileH2hCollapsible
                        matchupKey={`${slug}-${selectedWeekStart}-${mu.userIds.join("-")}`}
                        maxSlots={rowCount}
                        rowsLeft={mobileRowsLeft}
                        rowsRight={mobileRowsRight}
                        leagueSlug={slug}
                        wrestlerMeta={wrestlerMeta}
                        defaultOpen={viewerMatchup}
                        pickOwners={
                          viewerMatchup && viewerUserId && multiplierUi && !multiplierUi.locked
                            ? { left: teamData[0]!.userId, right: teamData[1]!.userId, viewerUserId }
                            : null
                        }
                        rosterOwners={
                          multiplierUi
                            ? { left: teamData[0]!.userId, right: teamData[1]!.userId }
                            : null
                        }
                        multiplierUses={multiplierUi?.uses ?? null}
                        lockedMarksByOwner={multiplierUi?.locked ? multiplierUi.lockedMarksByOwner : null}
                      />
                    </div>
                    <div className="matchups-scoreboard-table-wrap matchup-roster-desktop-wrap">{scoreboardTable}</div>
                  </div>
                ) : (
                  <div className="scoreboard-card scoreboard-card--multi" style={cardShellStyle}>
                    <div className="matchups-scoreboard-table-wrap">{scoreboardTable}</div>
                  </div>
                )}
              </section>
            );
            if (viewerMatchup && multiplierUi && user && selectedWeekStart && !multiplierUi.locked) {
              return (
                <MultiplierPickProvider
                  key={mu.userIds.join("-")}
                  leagueSlug={slug}
                  weekStart={selectedWeekStart}
                  viewerUserId={user.id}
                  open={multiplierUi.open}
                  locked={multiplierUi.locked}
                  uses={multiplierUi.uses}
                  initialMultiplierId={multiplierUi.myPick?.multiplier_wrestler_id ?? null}
                  initialBlockId={multiplierUi.myPick?.block_wrestler_id ?? null}
                  initialBlockOwnerId={multiplierUi.myPick?.block_target_user_id ?? null}
                >
                  {matchupCard}
                </MultiplierPickProvider>
              );
            }
            return matchupCard;
          })}
        </div>
      )}

      {multiplierUi ? <MultiplierLeagueWeekSection ui={multiplierUi} /> : null}
    </main>
  );
}
