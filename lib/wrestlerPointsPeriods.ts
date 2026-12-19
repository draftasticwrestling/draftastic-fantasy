import { getCivilYmdInPst } from "@/lib/pstCivilTime";

/** First calendar year offered in the League Leaders / Free Agents period menu. */
export const POINTS_FILTER_FIRST_YEAR = 2025;

export type PointsPeriodOption = { value: string; label: string };

function addDaysYmd(ymd: string, days: number): string {
  const date = new Date(`${ymd}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** 2025 through the current Pacific calendar year. 2027 appears on 1 Jan 2027. */
export function pointsFilterCalendarYears(nowMs = Date.now()): number[] {
  const parsed = Number(getCivilYmdInPst(nowMs).slice(0, 4));
  const end = Math.max(POINTS_FILTER_FIRST_YEAR, Number.isFinite(parsed) ? parsed : POINTS_FILTER_FIRST_YEAR);
  const years: number[] = [];
  for (let year = POINTS_FILTER_FIRST_YEAR; year <= end; year++) years.push(year);
  return years;
}

export function pointsPeriodMenuOptions(
  kind: "mobile" | "desktop",
  nowMs = Date.now(),
  opts?: { includeSinceLeagueStart?: boolean }
): PointsPeriodOption[] {
  const years = pointsFilterCalendarYears(nowMs).map((year) => ({
    value: String(year),
    label: String(year),
  }));
  const rolling: PointsPeriodOption[] = [
    { value: "last90", label: "Last 90" },
    { value: "last365", label: "Last 365" },
  ];
  const includeSinceLeagueStart = opts?.includeSinceLeagueStart ?? kind === "desktop";
  if (kind === "desktop") {
    return [
      ...(includeSinceLeagueStart ? [{ value: "sinceStart", label: "Since League Start" }] : []),
      ...rolling,
      ...years,
      { value: "allTime", label: "All-time" },
    ];
  }
  return [{ value: "allTime", label: "All-time" }, ...rolling, ...years];
}

/** Inclusive date windows for periods that are not the stored 2025 / 2026 columns. */
export function extraPointWindows(nowMs = Date.now()): { id: string; fromYmd: string; toYmd: string }[] {
  const today = getCivilYmdInPst(nowMs);
  const rolling = [
    { id: "last90", fromYmd: addDaysYmd(today, -90), toYmd: today },
    { id: "last365", fromYmd: addDaysYmd(today, -365), toYmd: today },
  ];
  const laterYears = pointsFilterCalendarYears(nowMs)
    .filter((year) => year > 2026)
    .map((year) => ({ id: String(year), fromYmd: `${year}-01-01`, toYmd: `${year}-12-31` }));
  return [...rolling, ...laterYears];
}
