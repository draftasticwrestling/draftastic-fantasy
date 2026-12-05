import { getCivilYmdInPst } from "@/lib/pstCivilTime";
import type { ChampionshipReignRow } from "@/lib/championshipTitleHistory";
import { formatChampionshipTitleForHolder, normalizeReignKind, stripChampionshipTitleHolderSuffix } from "@/lib/championshipReignKind";
import { FIRST_WEEKLY_BELT_WEEK_END_SUNDAY } from "@/lib/beltWeeklyHold";
import {
  FIRST_END_OF_MONTH_POINTS_DATE,
  LAST_CALENDAR_MONTH_END_BEFORE_WEEKLY_BELT,
  getBeltPointsForTitle,
  getFantasyBeltScoringDatesForReignPublicDisplay,
  getWeeklyHoldPointsForTitle,
} from "@/lib/scoring/endOfMonthBeltPoints.js";
import { getChampionshipRetirementYmd, isChampionshipRetiredForScoringDate } from "@/lib/retiredChampionships.js";
import { aggregateWrestlerPoints, getPointsForWrestler } from "@/lib/scoring/aggregateWrestlerPoints.js";
import { aggregateWrestlerMatchStats, getMatchStatsForWrestler } from "@/lib/scoring/aggregateWrestlerMatchStats.js";

/** First May–April season we have scored shows for. */
export const WRESTLER_SEASON_FIRST_START_YEAR = 2025;

const MONTH_DEFS: { month: number; label: string; long: string }[] = [
  { month: 5, label: "MAY", long: "May" },
  { month: 6, label: "JUN", long: "June" },
  { month: 7, label: "JUL", long: "July" },
  { month: 8, label: "AUG", long: "August" },
  { month: 9, label: "SEP", long: "September" },
  { month: 10, label: "OCT", long: "October" },
  { month: 11, label: "NOV", long: "November" },
  { month: 12, label: "DEC", long: "December" },
  { month: 1, label: "JAN", long: "January" },
  { month: 2, label: "FEB", long: "February" },
  { month: 3, label: "MAR", long: "March" },
  { month: 4, label: "APR", long: "April" },
];

export type SeasonMonthCell = {
  key: string;
  label: string;
  longLabel: string;
  year: number;
  started: boolean;
  wins: number;
  losses: number;
  points: number;
  heldTitle: boolean;
  titles: string[];
  isCurrent: boolean;
};

type GridEvent = { id: string; name?: string | null; date?: string | null; matches?: unknown };

function toScoredEvents(events: GridEvent[]): { id: string; name: string; date: string; matches?: object[] }[] {
  return events.map((event) => ({
    id: event.id,
    name: event.name ?? "",
    date: (event.date ?? "").slice(0, 10),
    matches: Array.isArray(event.matches) ? (event.matches as object[]) : undefined,
  }));
}

function monthBounds(startYear: number, month: number): { year: number; start: string; end: string; key: string } {
  const year = month >= 5 ? startYear : startYear + 1;
  const mm = String(month).padStart(2, "0");
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return {
    year,
    start: `${year}-${mm}-01`,
    end: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
    key: `${year}-${mm}`,
  };
}

/** May–April season that contains this civil date. January–April belong to the season that started the previous May. */
export function wrestlerSeasonStartYearContaining(ymd: string): number {
  const year = Number(ymd.slice(0, 4));
  const month = Number(ymd.slice(5, 7));
  if (!Number.isFinite(year) || !Number.isFinite(month)) return WRESTLER_SEASON_FIRST_START_YEAR;
  return month >= 5 ? year : year - 1;
}

export function clampWrestlerSeasonStartYear(requested: number | null, todayYmd: string): number {
  const current = wrestlerSeasonStartYearContaining(todayYmd);
  if (requested == null || !Number.isFinite(requested)) return current;
  return Math.min(current, Math.max(WRESTLER_SEASON_FIRST_START_YEAR, Math.trunc(requested)));
}

export function wrestlerSeasonShortLabel(startYear: number): string {
  return `${startYear}–${String(startYear + 1).slice(2)}`;
}

export function wrestlerSeasonRangeLabel(startYear: number): string {
  return `May ${startYear} – April ${startYear + 1}`;
}

function reignTitleLabel(reign: ChampionshipReignRow): string {
  const raw = stripChampionshipTitleHolderSuffix((reign.title ?? reign.title_name ?? "").trim());
  return formatChampionshipTitleForHolder(raw || "Championship", normalizeReignKind(reign.reign_kind));
}

function effectiveLostYmd(reign: ChampionshipReignRow, won: string): string | null {
  const lostRaw = reign.lost_date ?? reign.end_date ?? null;
  let lost = lostRaw != null && String(lostRaw).trim() !== "" ? String(lostRaw).slice(0, 10) : null;
  if (!lost) {
    const retiredAt =
      getChampionshipRetirementYmd(reign.championship_id) ??
      getChampionshipRetirementYmd(reign.title ?? reign.title_name);
    if (retiredAt && won && won < retiredAt) lost = retiredAt;
  }
  return lost;
}

function reignOverlaps(won: string, lost: string | null, start: string, end: string): boolean {
  if (!won || won > end) return false;
  if (lost != null && lost < start) return false;
  return true;
}

function holdPointsOnDate(titleName: string, ymd: string): number {
  if (!titleName || isChampionshipRetiredForScoringDate(titleName, ymd)) return 0;
  if (ymd >= FIRST_END_OF_MONTH_POINTS_DATE && ymd <= LAST_CALENDAR_MONTH_END_BEFORE_WEEKLY_BELT) {
    return getBeltPointsForTitle(titleName);
  }
  if (ymd >= FIRST_WEEKLY_BELT_WEEK_END_SUNDAY) return getWeeklyHoldPointsForTitle(titleName);
  return 0;
}

function roundPoints(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * One May–April season, in the spreadsheet layout: wins–losses, fantasy points, and whether they held a title.
 * Points are event scoring in that month plus title-hold credit whose lock date falls in the month.
 */
export function buildWrestlerSeasonMonthCells(input: {
  startYear: number;
  todayYmd?: string;
  events: GridEvent[];
  brandBySlug: Record<string, string | null | undefined> | null | undefined;
  wrestlerId: string;
  urlSlug: string;
  nameKey: string;
  reigns: ChampionshipReignRow[];
}): SeasonMonthCell[] {
  const todayYmd = input.todayYmd ?? getCivilYmdInPst(Date.now());
  const holdByMonth = new Map<string, number>();
  for (const reign of input.reigns) {
    const titleName = (reign.title ?? reign.title_name ?? "").trim();
    const dates = getFantasyBeltScoringDatesForReignPublicDisplay(reign, input.wrestlerId, input.urlSlug) as string[];
    for (const ymd of dates) {
      if (!ymd || ymd > todayYmd) continue;
      const pts = holdPointsOnDate(titleName, ymd);
      if (pts <= 0) continue;
      const key = ymd.slice(0, 7);
      holdByMonth.set(key, (holdByMonth.get(key) ?? 0) + pts);
    }
  }

  return MONTH_DEFS.map((def) => {
    const bounds = monthBounds(input.startYear, def.month);
    const started = bounds.start <= todayYmd;
    const through = bounds.end < todayYmd ? bounds.end : todayYmd;
    const monthEvents = started
      ? input.events.filter((event) => {
          const ymd = (event.date ?? "").slice(0, 10);
          return ymd >= bounds.start && ymd <= through;
        })
      : [];
    const scoredEvents = toScoredEvents(monthEvents);
    const pointsRow = getPointsForWrestler(
      aggregateWrestlerPoints(scoredEvents, input.brandBySlug),
      input.wrestlerId,
      input.nameKey
    );
    const stats = getMatchStatsForWrestler(
      aggregateWrestlerMatchStats(scoredEvents),
      input.wrestlerId,
      input.nameKey
    );
    const titles: string[] = [];
    if (started) {
      for (const reign of input.reigns) {
        const won = (reign.won_date ?? reign.start_date ?? "").slice(0, 10);
        const lost = effectiveLostYmd(reign, won);
        const retiredAt =
          getChampionshipRetirementYmd(reign.championship_id) ??
          getChampionshipRetirementYmd(reign.title ?? reign.title_name);
        if (!lost && retiredAt && won >= retiredAt) continue;
        if (!reignOverlaps(won, lost, bounds.start, through)) continue;
        const label = reignTitleLabel(reign);
        if (label && !titles.includes(label)) titles.push(label);
      }
    }
    const eventPoints = pointsRow.rsPoints + pointsRow.plePoints + pointsRow.beltPoints;
    return {
      key: bounds.key,
      label: def.label,
      longLabel: def.long,
      year: bounds.year,
      started,
      wins: stats.win,
      losses: stats.loss,
      points: roundPoints(eventPoints + (holdByMonth.get(bounds.key) ?? 0)),
      heldTitle: titles.length > 0,
      titles,
      isCurrent: bounds.key === todayYmd.slice(0, 7),
    };
  });
}
