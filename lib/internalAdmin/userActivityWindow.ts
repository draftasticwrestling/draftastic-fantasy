import { fromZonedTime } from "date-fns-tz";
import { BELT_HOLD_TIMEZONE, getCivilYmdInPst } from "@/lib/pstCivilTime";

/** Site-admin users list: who was active during the selected period. */
export const USER_ACTIVITY_FILTERS = [
  { id: "24h", label: "Last 24 hrs" },
  { id: "7d", label: "Last week" },
  { id: "30d", label: "Last 30 days" },
  { id: "this_month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "90d", label: "Last 90 days" },
  { id: "6mo", label: "Last 6 months" },
  { id: "all", label: "All-time" },
] as const;

export type UserActivityFilterId = (typeof USER_ACTIVITY_FILTERS)[number]["id"];

export type UserActivityWindow = {
  id: UserActivityFilterId;
  label: string;
  /** Inclusive. Omitted for All-time. */
  startIso?: string;
  /** Exclusive. Omitted when the window runs through now. */
  endIso?: string;
};

const FILTER_IDS = new Set<string>(USER_ACTIVITY_FILTERS.map((filter) => filter.id));

export function parseUserActivityFilter(raw: string | undefined): UserActivityFilterId {
  if (raw && FILTER_IDS.has(raw)) return raw as UserActivityFilterId;
  return "all";
}

export function userActivityFilterLabel(id: UserActivityFilterId): string {
  return USER_ACTIVITY_FILTERS.find((filter) => filter.id === id)?.label ?? "All-time";
}

function pstDayStartIso(ymd: string): string {
  return fromZonedTime(`${ymd}T00:00:00`, BELT_HOLD_TIMEZONE).toISOString();
}

function shiftUtcMonths(date: Date, delta: number): Date {
  const next = new Date(date.getTime());
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + delta);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

/** Pacific calendar months for This month and Last month. Other options are rolling windows ending now. */
export function userActivityWindow(id: UserActivityFilterId, now: Date = new Date()): UserActivityWindow {
  const label = userActivityFilterLabel(id);
  if (id === "all") return { id, label };

  const nowMs = now.getTime();
  if (id === "24h") {
    return { id, label, startIso: new Date(nowMs - 24 * 60 * 60 * 1000).toISOString() };
  }
  if (id === "7d") {
    return { id, label, startIso: new Date(nowMs - 7 * 24 * 60 * 60 * 1000).toISOString() };
  }
  if (id === "30d") {
    return { id, label, startIso: new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString() };
  }
  if (id === "90d") {
    return { id, label, startIso: new Date(nowMs - 90 * 24 * 60 * 60 * 1000).toISOString() };
  }
  if (id === "6mo") {
    return { id, label, startIso: shiftUtcMonths(now, -6).toISOString() };
  }

  const todayYmd = getCivilYmdInPst(nowMs);
  const [yearText, monthText] = todayYmd.split("-");
  const year = Number(yearText);
  const month = Number(monthText);
  const thisMonthStart = pstDayStartIso(`${yearText}-${monthText}-01`);
  if (id === "this_month") {
    return { id, label, startIso: thisMonthStart };
  }

  const prevYear = month === 1 ? year - 1 : year;
  const prevMonth = month === 1 ? 12 : month - 1;
  const prevStart = pstDayStartIso(
    `${prevYear}-${String(prevMonth).padStart(2, "0")}-01`
  );
  return { id, label, startIso: prevStart, endIso: thisMonthStart };
}

export function isoInActivityWindow(iso: string | null | undefined, window: UserActivityWindow): boolean {
  if (!window.startIso) return true;
  if (!iso) return false;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return false;
  if (t < Date.parse(window.startIso)) return false;
  if (window.endIso && t >= Date.parse(window.endIso)) return false;
  return true;
}
