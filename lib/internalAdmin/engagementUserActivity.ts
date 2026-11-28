import {
  eventOccurredInPeriod,
  type EngagementPeriodBounds,
} from "@/lib/internalAdmin/engagementPeriods";
import type { EngagementKpiCounts } from "@/lib/internalAdmin/engagementStats";

const ROSTER_EVENTS = new Set([
  "league.fa_add",
  "league.drop",
  "league.trade_proposed",
  "league.trade_executed",
]);

export type EngagementActivityEvent = {
  event_name: string;
  user_id: string | null;
  occurred_at: string;
};

/** One season member, with activity inside the selected window and last activity across loaded history. */
export type SeasonMemberActivity = {
  userId: string;
  /** Distinct UTC days with any visit or action inside the selected window. */
  activeDays: number;
  /** Latest visit or action in the loaded history, including days outside the window. */
  lastActiveAt: string | null;
  signIns: number;
  rosterMoves: number;
};

export type ActivityAudience = "active" | "inactive" | "all";

export type EngagementWindowAnalysis = {
  kpis: EngagementKpiCounts;
  activeUsers: number;
  signInUniqueUsers: number;
  articleViewUniqueUsers: number;
  resultsViewUniqueUsers: number;
  activity: SeasonMemberActivity[];
};

function emptyKpis(): EngagementKpiCounts {
  return {
    signIns: 0,
    faAdds: 0,
    drops: 0,
    tradesProposed: 0,
    tradesExecuted: 0,
    myFactionViews: 0,
    freeAgentsViews: 0,
    leadersViews: 0,
    loggedInViews: 0,
    sessionStarts: 0,
    articleViews: 0,
    resultsViews: 0,
  };
}

/** Per-user activity for `activityUserIds`, plus exact totals for every event in the window. */
export function analyzeEngagementEvents(
  events: EngagementActivityEvent[],
  bounds: EngagementPeriodBounds,
  activityUserIds: Iterable<string>
): EngagementWindowAnalysis {
  const byUser = new Map<string, SeasonMemberActivity & { days: Set<string> }>();
  for (const userId of activityUserIds) {
    if (!userId || byUser.has(userId)) continue;
    byUser.set(userId, {
      userId,
      activeDays: 0,
      lastActiveAt: null,
      signIns: 0,
      rosterMoves: 0,
      days: new Set<string>(),
    });
  }

  const kpis = emptyKpis();
  const activeUsers = new Set<string>();
  const signInUsers = new Set<string>();
  const articleUsers = new Set<string>();
  const resultsUsers = new Set<string>();

  for (const event of events) {
    const userId = event.user_id;
    const row = userId ? byUser.get(userId) : undefined;
    if (row && (!row.lastActiveAt || event.occurred_at > row.lastActiveAt)) {
      row.lastActiveAt = event.occurred_at;
    }
    if (!eventOccurredInPeriod(event.occurred_at, bounds)) continue;
    if (userId) activeUsers.add(userId);

    switch (event.event_name) {
      case "auth.sign_in":
        kpis.signIns += 1;
        if (userId) signInUsers.add(userId);
        if (row) row.signIns += 1;
        break;
      case "league.fa_add":
        kpis.faAdds += 1;
        break;
      case "league.drop":
        kpis.drops += 1;
        break;
      case "league.trade_proposed":
        kpis.tradesProposed += 1;
        break;
      case "league.trade_executed":
        kpis.tradesExecuted += 1;
        break;
      case "page.my_faction_view":
        kpis.myFactionViews += 1;
        break;
      case "page.free_agents_view":
        kpis.freeAgentsViews += 1;
        break;
      case "page.league_leaders_view":
        kpis.leadersViews += 1;
        break;
      case "page.logged_in_view":
        kpis.loggedInViews += 1;
        break;
      case "session.logged_in_start":
        kpis.sessionStarts += 1;
        break;
      case "page.news_article_view":
        kpis.articleViews += 1;
        if (userId) articleUsers.add(userId);
        break;
      case "page.event_results_view":
        kpis.resultsViews += 1;
        if (userId) resultsUsers.add(userId);
        break;
      default:
        break;
    }

    if (!row) continue;
    const day = event.occurred_at.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(day)) row.days.add(day);
    if (ROSTER_EVENTS.has(event.event_name)) row.rosterMoves += 1;
  }

  return {
    kpis,
    activeUsers: activeUsers.size,
    signInUniqueUsers: signInUsers.size,
    articleViewUniqueUsers: articleUsers.size,
    resultsViewUniqueUsers: resultsUsers.size,
    activity: [...byUser.values()].map((row) => ({
      userId: row.userId,
      activeDays: row.days.size,
      lastActiveAt: row.lastActiveAt,
      signIns: row.signIns,
      rosterMoves: row.rosterMoves,
    })),
  };
}

export function summarizeSeasonMemberActivity(
  memberIds: Iterable<string>,
  events: EngagementActivityEvent[],
  bounds: EngagementPeriodBounds
): SeasonMemberActivity[] {
  return analyzeEngagementEvents(events, bounds, memberIds).activity;
}

export function isActiveInWindow(row: SeasonMemberActivity): boolean {
  return row.activeDays > 0;
}

export function medianActiveDays(rows: SeasonMemberActivity[]): number | null {
  const days = rows.filter(isActiveInWindow).map((row) => row.activeDays);
  if (days.length === 0) return null;
  days.sort((a, b) => a - b);
  const mid = Math.floor(days.length / 2);
  if (days.length % 2 === 1) return days[mid]!;
  return Math.round((days[mid - 1]! + days[mid]!) / 2);
}

export function activeDayBuckets(rows: SeasonMemberActivity[]): {
  once: number;
  few: number;
  often: number;
} {
  let once = 0;
  let few = 0;
  let often = 0;
  for (const row of rows) {
    if (row.activeDays <= 0) continue;
    if (row.activeDays === 1) once += 1;
    else if (row.activeDays <= 3) few += 1;
    else often += 1;
  }
  return { once, few, often };
}

export function describeLastActive(
  iso: string | null,
  now: Date,
  lookbackDays: number | null
): { relative: string; absolute: string | null } {
  if (!iso) {
    return {
      relative: lookbackDays == null ? "No activity recorded" : `None in the last ${lookbackDays} days`,
      absolute: null,
    };
  }
  const then = Date.parse(iso);
  if (Number.isNaN(then)) {
    return {
      relative: lookbackDays == null ? "No activity recorded" : `None in the last ${lookbackDays} days`,
      absolute: null,
    };
  }
  const absolute = new Date(then).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  const elapsed = now.getTime() - then;
  if (elapsed < 60 * 60 * 1000) return { relative: "Just now", absolute };
  const hours = Math.floor(elapsed / (60 * 60 * 1000));
  if (hours < 24) {
    return { relative: hours === 1 ? "1 hour ago" : `${hours} hours ago`, absolute };
  }
  const days = Math.floor(hours / 24);
  if (days === 1) return { relative: "Yesterday", absolute };
  return { relative: `${days} days ago`, absolute };
}
