/**
 * League sidebar season timeline: one chronological numbered track — Raw, SmackDown,
 * optional NXT (weekly + NXT PLEs when the league includes NXT), and all other PLEs including season finales.
 */

import {
  classifyEventType,
  EVENT_TYPES,
  isNxtBrandEventType,
  isPLE,
} from "@/lib/scoring/parsers/eventClassifier.js";
import { isRoadToSummerSlam2026WithSummerslamFinale } from "@/lib/beltRts2026JulyDeferral";
import {
  isRoadToWarGamesSeasonSlug,
  leagueScoresWweMainEvent,
  leagueUsesWeeklyPstBeltHold,
  SALARY_CAP_CHAMPIONSHIP_PATHWAY_TITLE,
} from "@/lib/leagueStructure";
import { PUBLIC_SALARY_CAP_SEASON_SLUG } from "@/lib/publicLeagueSchedule";
import {
  championshipPathwayWeekNumberForDate,
  isChampionshipPathwayKickoffFriday,
} from "@/lib/championshipPathwaySchedule";

export type SeasonPhaseId =
  | "road-to-summerslam"
  | "road-to-war-games"
  | "road-to-wrestlemania"
  | "public-salary-cap";

export type SeasonPhaseInfo = {
  id: SeasonPhaseId;
  title: string;
};

const WEEKLY_TIMELINE_TYPES = new Set<string>([
  EVENT_TYPES.RAW,
  EVENT_TYPES.SMACKDOWN,
  EVENT_TYPES.MAIN_EVENT,
  EVENT_TYPES.JOHN_CENA_CLASSIC,
]);

/** Season-capping shows — bold in the UI. */
const FINALE_EVENT_TYPES = new Set<string>([
  EVENT_TYPES.WRESTLEMANIA_NIGHT_1,
  EVENT_TYPES.WRESTLEMANIA_NIGHT_2,
  EVENT_TYPES.SUMMERSLAM_NIGHT_1,
  EVENT_TYPES.SUMMERSLAM_NIGHT_2,
  EVENT_TYPES.SURVIVOR_SERIES,
]);

/** Final night of each “Road to…” arc — belt hold points factor after this PLE ends. */
const FINALE_PLE_BELT_ANCHOR_TYPES = new Set<string>([
  EVENT_TYPES.WRESTLEMANIA_NIGHT_2,
  EVENT_TYPES.SUMMERSLAM_NIGHT_2,
  EVENT_TYPES.SURVIVOR_SERIES,
]);

function beltFinaleLabelForEventType(t: string): string | null {
  if (t === EVENT_TYPES.WRESTLEMANIA_NIGHT_2) return "WrestleMania";
  if (t === EVENT_TYPES.SUMMERSLAM_NIGHT_2) return "SummerSlam";
  if (t === EVENT_TYPES.SURVIVOR_SERIES) return "Survivor Series";
  return null;
}

export type RawEventRow = {
  id: string;
  name: string | null;
  date: string | null;
  status: string | null;
};

/** Month-end title hold — shown under the last scheduled event of that month. */
export type MonthEndBeltSub = {
  creditDate: string;
  beltMonthLabel: string;
  completed: boolean;
};

/** Arc finale title hold — shown under the last night of SummerSlam / Survivor Series / WrestleMania. */
export type PleFinaleBeltSub = {
  label: string;
  date: string;
  completed: boolean;
  /** RTS 2026: season-end belt points use holders after this night (not July 31 month-end). */
  seasonEndBeltHold?: boolean;
};

/** Road to SummerSlam weekly title-hold: credit after last PLE in the segment, else after the last weekly TV show before the next Raw (SmackDown, or NXT when that is later in the segment). */
export type WeeklyBeltLockSub = {
  variant: "ple" | "smackdown" | "nxt";
  nextRawDate: string;
  completed: boolean;
};

export type TimelineStep = {
  index: number;
  id: string;
  name: string;
  date: string;
  completed: boolean;
  isNext: boolean;
  /** Weekly TV vs premium live event (for styling). */
  kind: "weekly" | "ple";
  /** WrestleMania / SummerSlam / Survivor Series caps — emphasize in UI. */
  isFinale: boolean;
  /** Present when this event is the last on the calendar month in this window. */
  monthEndBelt?: MonthEndBeltSub;
  /** Present when this PLE is the final night of the arc (WM / SS / SummerSlam). */
  pleFinaleBelt?: PleFinaleBeltSub;
  /** Weekly title-hold lock for leagues that use weekly belt scoring (e.g. Road to SummerSlam). */
  weeklyBeltLock?: WeeklyBeltLockSub;
  /** Championship Pathway fantasy week (1–12) when league uses salary cap format. */
  fantasyWeek?: number;
  /** First event in this fantasy week — show a week header in the UI. */
  fantasyWeekHeader?: boolean;
};

export type LeagueSeasonTimelinePayload = {
  seasonPhase: SeasonPhaseInfo;
  windowStart: string;
  windowEnd: string;
  steps: TimelineStep[];
  /** YYYY-MM-DD server-ish “today” for client display consistency */
  today: string;
};

/**
 * Three annual arcs (approximate WWE calendar):
 * - May–Jul: Road to SummerSlam
 * - Aug–Oct: Road to War Games
 * - Nov–Apr: Road to WrestleMania (wraps year)
 */
export function seasonPhaseFromYmd(ymd: string, seasonSlug?: string | null): SeasonPhaseInfo {
  if (seasonSlug === PUBLIC_SALARY_CAP_SEASON_SLUG) {
    return { id: "public-salary-cap", title: SALARY_CAP_CHAMPIONSHIP_PATHWAY_TITLE };
  }
  if (isRoadToWarGamesSeasonSlug(seasonSlug)) {
    return { id: "road-to-war-games", title: "The Road to War Games" };
  }
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) {
    return { id: "road-to-wrestlemania", title: "The Road to WrestleMania" };
  }
  const month = Number(ymd.slice(5, 7));
  if (month >= 5 && month <= 7) {
    return { id: "road-to-summerslam", title: "The Road to SummerSlam" };
  }
  if (month >= 8 && month <= 10) {
    return { id: "road-to-war-games", title: "The Road to War Games" };
  }
  return { id: "road-to-wrestlemania", title: "The Road to WrestleMania" };
}

function compareYmd(a: string, b: string): number {
  return a.localeCompare(b);
}

type MainTrackRow = {
  row: RawEventRow;
  kind: "weekly" | "ple";
  isFinale: boolean;
  pleEventType?: string;
};

/**
 * For each Raw on the timeline, weekly belt credit attaches to the last PLE since the prior Raw,
 * or the last SmackDown (non–include-NXT leagues), or the chronologically last SmackDown / NXT weekly
 * in that span when the league includes NXT.
 */
function weeklyBeltLockMarkersByTrackIndex(
  mainTrackRows: MainTrackRow[],
  todayYmd: string,
  enabled: boolean,
  includeNxt: boolean
): Map<number, WeeklyBeltLockSub> {
  const out = new Map<number, WeeklyBeltLockSub>();
  if (!enabled || mainTrackRows.length === 0) return out;
  let lastSd = -1;
  let lastPle = -1;
  let lastMinorTv = -1;
  let lastMinorTvVariant: "smackdown" | "nxt" = "smackdown";
  for (let i = 0; i < mainTrackRows.length; i++) {
    const { row, kind } = mainTrackRows[i]!;
    const t = classifyEventType(row.name ?? "", row.id);
    if (kind === "ple") {
      lastPle = i;
    } else if (t === EVENT_TYPES.SMACKDOWN) {
      lastSd = i;
      if (includeNxt) {
        lastMinorTv = i;
        lastMinorTvVariant = "smackdown";
      }
    } else if (includeNxt && t === EVENT_TYPES.NXT) {
      lastMinorTv = i;
      lastMinorTvVariant = "nxt";
    }
    if (t === EVENT_TYPES.RAW) {
      const rawDate = row.date!.slice(0, 10);
      let attrib = -1;
      let variant: WeeklyBeltLockSub["variant"] = "smackdown";
      if (lastPle >= 0) {
        attrib = lastPle;
        variant = "ple";
      } else if (includeNxt && lastMinorTv >= 0) {
        attrib = lastMinorTv;
        variant = lastMinorTvVariant;
      } else if (!includeNxt && lastSd >= 0) {
        attrib = lastSd;
        variant = "smackdown";
      }
      if (attrib >= 0) {
        out.set(attrib, {
          variant,
          nextRawDate: rawDate,
          completed: compareYmd(todayYmd, rawDate) > 0,
        });
      }
      lastSd = -1;
      lastPle = -1;
      lastMinorTv = -1;
    }
  }
  return out;
}

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
] as const;

function monthFullLabelFromYmd(ymd: string): string {
  const m = Number(ymd.slice(5, 7));
  if (m < 1 || m > 12) return "";
  return MONTH_NAMES[m - 1] ?? "";
}

/** First calendar day of the month after `ymd`'s month (when prior month-end belt factors credit). */
function firstDayOfFollowingMonth(ymd: string): string {
  const y = Number(ymd.slice(0, 4));
  const m = Number(ymd.slice(5, 7));
  if (m === 12) return `${y + 1}-01-01`;
  const nm = m + 1;
  return `${y}-${String(nm).padStart(2, "0")}-01`;
}

/**
 * Build timeline from Supabase `events` rows. Uses effective league start (draft-first)
 * and end_date upper bound (inclusive).
 */
export function buildLeagueSeasonTimeline(params: {
  events: RawEventRow[];
  effectiveStartYmd: string;
  endDateYmd: string | null;
  todayYmd: string;
  /** When this league uses weekly belt scoring, timeline shows weekly locks instead of calendar month-end belt rows. */
  seasonSlug?: string | null;
  /** NXT weekly shows and NXT-brand PLEs appear on the track; weekly belt hints consider NXT vs SmackDown order. */
  includeNxt?: boolean;
  /** Salary-cap leagues use the Championship Pathway title instead of Road to… arcs. */
  isSalaryCapFormat?: boolean;
}): LeagueSeasonTimelinePayload {
  const { events, effectiveStartYmd, endDateYmd, todayYmd, seasonSlug, includeNxt = false, isSalaryCapFormat = false } =
    params;
  const windowStart = effectiveStartYmd;
  const windowEnd = endDateYmd && /^\d{4}-\d{2}-\d{2}$/.test(endDateYmd) ? endDateYmd : "2099-12-31";

  const seasonPhase = isSalaryCapFormat
    ? { id: "public-salary-cap" as const, title: SALARY_CAP_CHAMPIONSHIP_PATHWAY_TITLE }
    : seasonPhaseFromYmd(windowStart, seasonSlug);
  const mergeJulyMonthEndIntoSummerslamFinale = isRoadToSummerSlam2026WithSummerslamFinale(windowEnd);

  const inWindow = (dateStr: string | null): dateStr is string => {
    if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr.slice(0, 10))) return false;
    const d = dateStr.slice(0, 10);
    return compareYmd(d, windowStart) >= 0 && compareYmd(d, windowEnd) <= 0;
  };

  const completed = (row: RawEventRow): boolean => {
    const s = (row.status ?? "").toLowerCase();
    if (s === "completed") return true;
    const d = row.date?.slice(0, 10);
    if (d && compareYmd(d, todayYmd) < 0) return true;
    return false;
  };

  const sorted = [...events].filter((e) => inWindow(e.date)).sort((a, b) => {
    const da = a.date?.slice(0, 10) ?? "";
    const db = b.date?.slice(0, 10) ?? "";
    return compareYmd(da, db);
  });

  const mainTrackRows: MainTrackRow[] = [];

  for (const row of sorted) {
    const t = classifyEventType(row.name ?? "", row.id);
    if (t === EVENT_TYPES.UNKNOWN) continue;
    if (t === EVENT_TYPES.MAIN_EVENT && !leagueScoresWweMainEvent(seasonSlug)) continue;
    if (!includeNxt && isNxtBrandEventType(t)) continue;
    if (WEEKLY_TIMELINE_TYPES.has(t)) {
      mainTrackRows.push({ row, kind: "weekly", isFinale: false });
    } else if (includeNxt && t === EVENT_TYPES.NXT) {
      mainTrackRows.push({ row, kind: "weekly", isFinale: false });
    } else if (isPLE(t)) {
      mainTrackRows.push({
        row,
        kind: "ple",
        isFinale: FINALE_EVENT_TYPES.has(t),
        pleEventType: t,
      });
    }
  }

  /** Match belt strip to the arc shown in the title (May–Jul = Road to SummerSlam), not only DB `season_slug`. */
  const useWeeklyBeltTimeline =
    leagueUsesWeeklyPstBeltHold(seasonSlug ?? null) ||
    seasonPhase.id === "road-to-summerslam" ||
    seasonPhase.id === "public-salary-cap";
  const weeklyBeltByIndex = weeklyBeltLockMarkersByTrackIndex(
    mainTrackRows,
    todayYmd,
    useWeeklyBeltTimeline,
    includeNxt
  );

  const steps: Omit<TimelineStep, "isNext">[] = [];
  let eventOrdinal = 0;
  let lastFantasyWeek: number | null = null;
  const useChampionshipPathwayWeeks =
    isSalaryCapFormat && isChampionshipPathwayKickoffFriday(windowStart);

  for (let i = 0; i < mainTrackRows.length; i++) {
    const { row, kind, isFinale, pleEventType } = mainTrackRows[i]!;
    const currDate = row.date!.slice(0, 10);

    const isLastEventOfMonth =
      i === mainTrackRows.length - 1 ||
      currDate.slice(0, 7) !== mainTrackRows[i + 1]!.row.date!.slice(0, 7);

    let monthEndBelt: MonthEndBeltSub | undefined;
    if (!useWeeklyBeltTimeline && isLastEventOfMonth) {
      const creditStarts = firstDayOfFollowingMonth(currDate);
      monthEndBelt = {
        creditDate: creditStarts,
        beltMonthLabel: monthFullLabelFromYmd(currDate),
        completed: compareYmd(todayYmd, creditStarts) >= 0,
      };
    }

    let pleFinaleBelt: PleFinaleBeltSub | undefined;
    if (
      kind === "ple" &&
      pleEventType &&
      FINALE_PLE_BELT_ANCHOR_TYPES.has(pleEventType)
    ) {
      const finaleLabel = beltFinaleLabelForEventType(pleEventType);
      if (finaleLabel) {
        pleFinaleBelt = {
          label: finaleLabel,
          date: currDate,
          completed: completed(row),
        };
      }
    }

    /** Finale arc belt supersedes month-end copy on the same night (e.g. WM Night 2). */
    if (pleFinaleBelt) {
      monthEndBelt = undefined;
    }

    /** RTS 2026: no separate July month-end row; season-end belt is holders after SummerSlam Night 2. */
    if (mergeJulyMonthEndIntoSummerslamFinale && monthEndBelt?.beltMonthLabel === "July") {
      monthEndBelt = undefined;
    }
    if (
      mergeJulyMonthEndIntoSummerslamFinale &&
      pleFinaleBelt &&
      pleEventType === EVENT_TYPES.SUMMERSLAM_NIGHT_2
    ) {
      pleFinaleBelt = { ...pleFinaleBelt, seasonEndBeltHold: true };
    }

    eventOrdinal++;
    const fantasyWeek = useChampionshipPathwayWeeks
      ? championshipPathwayWeekNumberForDate(currDate, windowStart, windowEnd)
      : null;
    const fantasyWeekHeader =
      fantasyWeek != null && fantasyWeek !== lastFantasyWeek ? true : undefined;
    if (fantasyWeek != null) lastFantasyWeek = fantasyWeek;

    steps.push({
      index: eventOrdinal,
      id: row.id,
      name: row.name ?? "Event",
      date: currDate,
      completed: completed(row),
      kind,
      isFinale,
      monthEndBelt,
      pleFinaleBelt,
      weeklyBeltLock: weeklyBeltByIndex.get(i),
      fantasyWeek: fantasyWeek ?? undefined,
      fantasyWeekHeader,
    });
  }

  const firstIncomplete = steps.findIndex((s) => !s.completed);

  const stepsOut: TimelineStep[] = steps.map((s, i) => ({
    ...s,
    isNext: i === firstIncomplete && firstIncomplete >= 0,
  }));

  return {
    seasonPhase,
    windowStart,
    windowEnd: endDateYmd && /^\d{4}-\d{2}-\d{2}$/.test(endDateYmd) ? endDateYmd : windowEnd,
    steps: stepsOut,
    today: todayYmd,
  };
}
