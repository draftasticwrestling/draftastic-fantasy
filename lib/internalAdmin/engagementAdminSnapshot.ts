import "server-only";

import { unstable_cache } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getServiceRoleClient } from "@/lib/internalAdmin/serviceClient";
import {
  ENGAGEMENT_ALL_TIME,
  ENGAGEMENT_PERIOD_KEYS,
  type EngagementPeriodKey,
  engagementPeriodBounds,
  type SeasonCalendarRange,
} from "@/lib/internalAdmin/engagementPeriods";
import {
  type DailyEngagementTrendRow,
  type EngagementKpiCounts,
  dailyTrendFromEvents,
  engagementDistinctUserCount,
  fetchDailyEngagementTrend,
  fetchEngagementKpiCounts,
  fetchSeasonCalendarRange,
  paginateAllEngagementRows,
  paginateContentEngagementRows,
  paginateSeasonEngagementRows,
} from "@/lib/internalAdmin/engagementStats";
import {
  analyzeEngagementEvents,
  type SeasonMemberActivity,
} from "@/lib/internalAdmin/engagementUserActivity";

/** Cached admin engagement bundle; stale up to this many seconds is acceptable. */
export const ENGAGEMENT_ADMIN_CACHE_SECONDS = 3600;

export type EngagementPeriodSnapshot = {
  kpis: EngagementKpiCounts;
  /** Distinct users with any season-scoped engagement event in the window. */
  activeUsers: number;
  signInUniqueUsers: number;
  articleViewUniqueUsers: number;
  resultsViewUniqueUsers: number;
};

export type EngagementAdminSnapshot = {
  seasonSlug: string;
  computedAt: string;
  cacheTtlSeconds: number;
  seasonCalendar: SeasonCalendarRange;
  periods: Record<EngagementPeriodKey, EngagementPeriodSnapshot>;
  dailyTrend: DailyEngagementTrendRow[];
};

async function buildPeriodSnapshot(
  admin: SupabaseClient,
  seasonSlug: string,
  period: EngagementPeriodKey,
  seasonCalendar: SeasonCalendarRange,
  now: Date
): Promise<EngagementPeriodSnapshot> {
  const bounds = engagementPeriodBounds(period, seasonCalendar, now);
  const countOpts = {
    startInclusiveIso: bounds.startInclusiveIso,
    endExclusiveIso: bounds.endExclusiveIso,
  };

  const [kpis, activeUsers, signInUniqueUsers, articleViewUniqueUsers, resultsViewUniqueUsers] =
    await Promise.all([
      fetchEngagementKpiCounts(admin, seasonSlug, bounds),
      engagementDistinctUserCount(admin, {
        seasonSlug,
        seasonScoped: true,
        ...countOpts,
      }),
      engagementDistinctUserCount(admin, {
        seasonSlug,
        seasonScoped: true,
        eventName: "auth.sign_in",
        ...countOpts,
      }),
      engagementDistinctUserCount(admin, {
        seasonSlug,
        seasonScoped: false,
        eventName: "page.news_article_view",
        ...countOpts,
      }),
      engagementDistinctUserCount(admin, {
        seasonSlug,
        seasonScoped: false,
        eventName: "page.event_results_view",
        ...countOpts,
      }),
    ]);

  return {
    kpis,
    activeUsers,
    signInUniqueUsers,
    articleViewUniqueUsers,
    resultsViewUniqueUsers,
  };
}

export async function computeEngagementAdminSnapshot(
  admin: SupabaseClient,
  seasonSlug: string
): Promise<EngagementAdminSnapshot> {
  const now = new Date();
  const seasonCalendar = await fetchSeasonCalendarRange(admin, seasonSlug);

  const periods = {} as Record<EngagementPeriodKey, EngagementPeriodSnapshot>;
  for (const period of ENGAGEMENT_PERIOD_KEYS) {
    if (period === "all_time") continue;
    periods[period] = await buildPeriodSnapshot(admin, seasonSlug, period, seasonCalendar, now);
  }
  periods.all_time = periods.full_season;

  const dailyTrend = await fetchDailyEngagementTrend(admin, seasonSlug, 21);

  return {
    seasonSlug,
    computedAt: now.toISOString(),
    cacheTtlSeconds: ENGAGEMENT_ADMIN_CACHE_SECONDS,
    seasonCalendar,
    periods,
    dailyTrend,
  };
}

const loadEngagementAdminSnapshot = unstable_cache(
  async (seasonSlug: string): Promise<EngagementAdminSnapshot | null> => {
    const admin = getServiceRoleClient();
    if (!admin) return null;
    return computeEngagementAdminSnapshot(admin, seasonSlug);
  },
  ["engagement-admin-snapshot-v3"],
  { revalidate: ENGAGEMENT_ADMIN_CACHE_SECONDS, tags: ["engagement-admin"] }
);

export async function getEngagementAdminSnapshot(
  seasonSlug: string
): Promise<EngagementAdminSnapshot | null> {
  if (!seasonSlug.trim()) return null;
  return loadEngagementAdminSnapshot(seasonSlug);
}

const USER_TABLE_LOOKBACK_DAYS = 120;

const loadEngagementUserTableRows = unstable_cache(
  async (seasonSlug: string) => {
    const admin = getServiceRoleClient();
    if (!admin) {
      return { seasonRows: [], contentRows: [], sinceIso: "", lookbackDays: USER_TABLE_LOOKBACK_DAYS };
    }
    const sinceIso = new Date(
      Date.now() - USER_TABLE_LOOKBACK_DAYS * 24 * 60 * 60 * 1000
    ).toISOString();
    const [seasonRows, contentRows] = await Promise.all([
      paginateSeasonEngagementRows(admin, seasonSlug, sinceIso),
      paginateContentEngagementRows(admin, sinceIso),
    ]);
    return { seasonRows, contentRows, sinceIso, lookbackDays: USER_TABLE_LOOKBACK_DAYS };
  },
  ["engagement-admin-user-rows-v1"],
  { revalidate: ENGAGEMENT_ADMIN_CACHE_SECONDS, tags: ["engagement-admin"] }
);

export async function getEngagementAdminUserTableRows(seasonSlug: string) {
  if (!seasonSlug.trim()) {
    return { seasonRows: [], contentRows: [], sinceIso: "", lookbackDays: USER_TABLE_LOOKBACK_DAYS };
  }
  return loadEngagementUserTableRows(seasonSlug);
}

export type EngagementAllTimeBundle = {
  snapshot: EngagementAdminSnapshot;
  activityByPeriod: Record<EngagementPeriodKey, SeasonMemberActivity[]>;
  truncated: boolean;
};

function userIdsInEvents(events: { user_id: string | null }[]): string[] {
  const ids = new Set<string>();
  for (const event of events) {
    if (event.user_id) ids.add(event.user_id);
  }
  return [...ids];
}

export async function computeEngagementAllTimeBundle(
  admin: SupabaseClient
): Promise<EngagementAllTimeBundle> {
  const now = new Date();
  const { rows, truncated } = await paginateAllEngagementRows(admin);
  const seenUserIds = userIdsInEvents(rows);
  const periods = {} as Record<EngagementPeriodKey, EngagementPeriodSnapshot>;
  const activityByPeriod = {} as Record<EngagementPeriodKey, SeasonMemberActivity[]>;

  for (const period of ENGAGEMENT_PERIOD_KEYS) {
    const bounds = engagementPeriodBounds(period, null, now);
    const analyzed = analyzeEngagementEvents(rows, bounds, seenUserIds);
    periods[period] = {
      kpis: analyzed.kpis,
      activeUsers: analyzed.activeUsers,
      signInUniqueUsers: analyzed.signInUniqueUsers,
      articleViewUniqueUsers: analyzed.articleViewUniqueUsers,
      resultsViewUniqueUsers: analyzed.resultsViewUniqueUsers,
    };
    activityByPeriod[period] = analyzed.activity;
  }

  return {
    snapshot: {
      seasonSlug: ENGAGEMENT_ALL_TIME,
      computedAt: now.toISOString(),
      cacheTtlSeconds: ENGAGEMENT_ADMIN_CACHE_SECONDS,
      seasonCalendar: { startYmd: null, endYmd: null },
      periods,
      dailyTrend: dailyTrendFromEvents(rows, 21),
    },
    activityByPeriod,
    truncated,
  };
}

const loadEngagementAllTimeBundle = unstable_cache(
  async (): Promise<EngagementAllTimeBundle | null> => {
    const admin = getServiceRoleClient();
    if (!admin) return null;
    return computeEngagementAllTimeBundle(admin);
  },
  ["engagement-admin-all-time-v1"],
  { revalidate: ENGAGEMENT_ADMIN_CACHE_SECONDS, tags: ["engagement-admin"] }
);

export async function getEngagementAllTimeBundle(): Promise<EngagementAllTimeBundle | null> {
  return loadEngagementAllTimeBundle();
}
