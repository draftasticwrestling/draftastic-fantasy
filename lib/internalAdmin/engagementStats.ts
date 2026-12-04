import type { SupabaseClient } from "@supabase/supabase-js";
import type { EngagementPeriodBounds } from "@/lib/internalAdmin/engagementPeriods";
import { utcNextCalendarDayYmd } from "@/lib/internalAdmin/engagementPeriods";

export type EngagementRow = {
  event_name: string;
  user_id: string | null;
  occurred_at: string;
  path: string | null;
};

export type EngagementKpiCounts = {
  signIns: number;
  faAdds: number;
  drops: number;
  tradesProposed: number;
  tradesExecuted: number;
  myFactionViews: number;
  freeAgentsViews: number;
  leadersViews: number;
  loggedInViews: number;
  sessionStarts: number;
  articleViews: number;
  resultsViews: number;
};

export { utcNextCalendarDayYmd };

/** UTC calendar days newest-first: today = index 0, … `count - 1` days ago. */
export function lastUtcCalendarDays(count: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() - i);
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

type CountOpts = {
  eventName: string;
  /** When set, `eq("season_slug", value)`. When `null`, `is("season_slug", null)`. When omitted, no season filter. */
  seasonSlug?: string | null;
  startInclusiveIso?: string;
  endExclusiveIso?: string;
};

/**
 * Exact row count (PostgREST `count: exact`, `head: true`). Uses primary key for minimal payload.
 */
export async function engagementEventCount(
  admin: SupabaseClient,
  opts: CountOpts
): Promise<number> {
  let q = admin.from("engagement_events").select("id", { count: "exact", head: true }).eq("event_name", opts.eventName);
  if (opts.seasonSlug === null) q = q.is("season_slug", null);
  else if (typeof opts.seasonSlug === "string" && opts.seasonSlug.length > 0) {
    q = q.eq("season_slug", opts.seasonSlug);
  }
  if (opts.startInclusiveIso) q = q.gte("occurred_at", opts.startInclusiveIso);
  if (opts.endExclusiveIso) q = q.lt("occurred_at", opts.endExclusiveIso);
  const { count, error } = await q;
  if (error) return 0;
  return typeof count === "number" ? count : 0;
}

export type DailyEngagementTrendRow = {
  day: string;
  signIns: number;
  faAdds: number;
  drops: number;
  tradesExecuted: number;
  loggedInViews: number;
  articleViews: number;
  resultsViews: number;
};

/**
 * Per-day counts for the admin “Daily trend” table. Uses indexed count queries (not a 50k row cap),
 * so sign-ins / roster actions do not disappear when `page.logged_in_view` volume is high.
 */
export async function fetchDailyEngagementTrend(
  admin: SupabaseClient,
  seasonSlug: string,
  dayCount = 21
): Promise<DailyEngagementTrendRow[]> {
  const days = lastUtcCalendarDays(dayCount);
  return Promise.all(
    days.map(async (day) => {
      const startInclusiveIso = `${day}T00:00:00.000Z`;
      const endExclusiveIso = `${utcNextCalendarDayYmd(day)}T00:00:00.000Z`;
      const [
        signIns,
        faAdds,
        drops,
        tradesExecuted,
        loggedInViews,
        articleViews,
        resultsViews,
      ] = await Promise.all([
        engagementEventCount(admin, {
          eventName: "auth.sign_in",
          seasonSlug,
          startInclusiveIso,
          endExclusiveIso,
        }),
        engagementEventCount(admin, {
          eventName: "league.fa_add",
          seasonSlug,
          startInclusiveIso,
          endExclusiveIso,
        }),
        engagementEventCount(admin, {
          eventName: "league.drop",
          seasonSlug,
          startInclusiveIso,
          endExclusiveIso,
        }),
        engagementEventCount(admin, {
          eventName: "league.trade_executed",
          seasonSlug,
          startInclusiveIso,
          endExclusiveIso,
        }),
        engagementEventCount(admin, {
          eventName: "page.logged_in_view",
          seasonSlug,
          startInclusiveIso,
          endExclusiveIso,
        }),
        engagementEventCount(admin, {
          eventName: "page.news_article_view",
          seasonSlug: null,
          startInclusiveIso,
          endExclusiveIso,
        }),
        engagementEventCount(admin, {
          eventName: "page.event_results_view",
          seasonSlug: null,
          startInclusiveIso,
          endExclusiveIso,
        }),
      ]);
      return {
        day,
        signIns,
        faAdds,
        drops,
        tradesExecuted,
        loggedInViews,
        articleViews,
        resultsViews,
      };
    })
  );
}

/** Daily trend from an already loaded event list. Days outside the latest `dayCount` are ignored. */
export function dailyTrendFromEvents(
  events: EngagementRow[],
  dayCount = 21
): DailyEngagementTrendRow[] {
  const days = lastUtcCalendarDays(dayCount);
  const byDay = new Map<string, DailyEngagementTrendRow>(
    days.map((day) => [
      day,
      {
        day,
        signIns: 0,
        faAdds: 0,
        drops: 0,
        tradesExecuted: 0,
        loggedInViews: 0,
        articleViews: 0,
        resultsViews: 0,
      },
    ])
  );
  for (const event of events) {
    const row = byDay.get(event.occurred_at.slice(0, 10));
    if (!row) continue;
    if (event.event_name === "auth.sign_in") row.signIns += 1;
    else if (event.event_name === "league.fa_add") row.faAdds += 1;
    else if (event.event_name === "league.drop") row.drops += 1;
    else if (event.event_name === "league.trade_executed") row.tradesExecuted += 1;
    else if (event.event_name === "page.logged_in_view") row.loggedInViews += 1;
    else if (event.event_name === "page.news_article_view") row.articleViews += 1;
    else if (event.event_name === "page.event_results_view") row.resultsViews += 1;
  }
  return days.map((day) => byDay.get(day)!);
}

/** KPI totals for a season, optionally bounded by UTC window. */
export async function fetchEngagementKpiCounts(
  admin: SupabaseClient,
  seasonSlug: string,
  bounds: EngagementPeriodBounds = {}
): Promise<EngagementKpiCounts> {
  const { startInclusiveIso, endExclusiveIso } = bounds;
  const [
    signIns,
    faAdds,
    drops,
    tradesProposed,
    tradesExecuted,
    myFactionViews,
    freeAgentsViews,
    leadersViews,
    loggedInViews,
    sessionStarts,
    articleViews,
    resultsViews,
  ] = await Promise.all([
    engagementEventCount(admin, {
      eventName: "auth.sign_in",
      seasonSlug,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "league.fa_add",
      seasonSlug,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "league.drop",
      seasonSlug,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "league.trade_proposed",
      seasonSlug,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "league.trade_executed",
      seasonSlug,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "page.my_faction_view",
      seasonSlug,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "page.free_agents_view",
      seasonSlug,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "page.league_leaders_view",
      seasonSlug,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "page.logged_in_view",
      seasonSlug,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "session.logged_in_start",
      seasonSlug,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "page.news_article_view",
      seasonSlug: null,
      startInclusiveIso,
      endExclusiveIso,
    }),
    engagementEventCount(admin, {
      eventName: "page.event_results_view",
      seasonSlug: null,
      startInclusiveIso,
      endExclusiveIso,
    }),
  ]);
  return {
    signIns,
    faAdds,
    drops,
    tradesProposed,
    tradesExecuted,
    myFactionViews,
    freeAgentsViews,
    leadersViews,
    loggedInViews,
    sessionStarts,
    articleViews,
    resultsViews,
  };
}

/** @deprecated Use {@link fetchEngagementKpiCounts} with empty bounds. */
export async function fetchSeasonEngagementKpiCounts(
  admin: SupabaseClient,
  seasonSlug: string
): Promise<EngagementKpiCounts> {
  return fetchEngagementKpiCounts(admin, seasonSlug, {});
}

/**
 * Exact `count(distinct user_id)` via DB RPC (see `engagement_distinct_user_count.sql`).
 * Falls back to row scan when RPC is not deployed.
 */
export async function engagementDistinctUserCount(
  admin: SupabaseClient,
  opts: {
    seasonSlug: string;
    seasonScoped: boolean;
    eventName?: string | null;
    startInclusiveIso?: string;
    endExclusiveIso?: string;
  }
): Promise<number> {
  const { data, error } = await admin.rpc("engagement_distinct_user_count", {
    p_event_name: opts.eventName ?? null,
    p_season_slug: opts.seasonSlug,
    p_season_scoped: opts.seasonScoped,
    p_start: opts.startInclusiveIso ?? null,
    p_end: opts.endExclusiveIso ?? null,
  });
  if (!error && typeof data === "number") return data;
  if (error) {
    console.warn("[engagement] distinct user RPC unavailable, scanning rows", error.message);
  }
  return distinctUserIdsForEngagementEvent(admin, {
    eventName: opts.eventName ?? undefined,
    seasonSlug: opts.seasonScoped ? opts.seasonSlug : null,
    sinceIso: opts.startInclusiveIso,
    endExclusiveIso: opts.endExclusiveIso,
    maxScanRows: 800_000,
  }).then((s) => s.size);
}

export async function fetchSeasonCalendarRange(
  admin: SupabaseClient,
  seasonSlug: string
): Promise<import("@/lib/internalAdmin/engagementPeriods").SeasonCalendarRange> {
  const { data } = await admin
    .from("leagues")
    .select("start_date, end_date")
    .eq("season_slug", seasonSlug)
    .limit(4000);
  const rows = (data ?? []) as { start_date?: string | null; end_date?: string | null }[];
  const starts = rows.map((r) => (r.start_date ?? "").trim()).filter(Boolean);
  const ends = rows.map((r) => (r.end_date ?? "").trim()).filter(Boolean);
  starts.sort();
  ends.sort();
  return {
    startYmd: starts[0] ?? null,
    endYmd: ends.length > 0 ? ends[ends.length - 1]! : null,
  };
}

/**
 * Paginate season engagement rows for the per-user table (avoids the 50k “recent only” bias).
 * Caps total rows to protect admin page latency.
 */
export async function paginateSeasonEngagementRows(
  admin: SupabaseClient,
  seasonSlug: string,
  sinceIso: string,
  opts?: { pageSize?: number; maxRows?: number }
): Promise<EngagementRow[]> {
  const pageSize = opts?.pageSize ?? 4000;
  const maxRows = opts?.maxRows ?? 250_000;
  const out: EngagementRow[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const to = from + pageSize - 1;
    const { data, error } = await admin
      .from("engagement_events")
      .select("event_name, user_id, occurred_at, path")
      .eq("season_slug", seasonSlug)
      .neq("event_name", "site.issue")
      .gte("occurred_at", sinceIso)
      .order("occurred_at", { ascending: true })
      .range(from, to);
    if (error || !data?.length) break;
    out.push(...(data as EngagementRow[]));
    if (data.length < pageSize) break;
  }
  return out;
}

/**
 * Distinct `user_id` values for an event (non-null users only), by scanning rows in `occurred_at` order.
 * Used for “unique users” KPIs without SQL `count(distinct)`.
 */
export async function distinctUserIdsForEngagementEvent(
  admin: SupabaseClient,
  opts: {
    eventName?: string;
    seasonSlug?: string | null;
    /** When set, only rows with `occurred_at >= sinceIso`. */
    sinceIso?: string;
    endExclusiveIso?: string;
    maxScanRows?: number;
  }
): Promise<Set<string>> {
  const pageSize = 6000;
  const maxScan = opts.maxScanRows ?? 600_000;
  const seen = new Set<string>();
  for (let from = 0; from < maxScan; from += pageSize) {
    const to = from + pageSize - 1;
    let q = admin
      .from("engagement_events")
      .select("user_id")
      .not("user_id", "is", null)
      .neq("event_name", "site.issue")
      .order("occurred_at", { ascending: true })
      .range(from, to);
    if (opts.eventName) q = q.eq("event_name", opts.eventName);
    if (opts.seasonSlug === null) q = q.is("season_slug", null);
    else if (typeof opts.seasonSlug === "string" && opts.seasonSlug.length > 0) {
      q = q.eq("season_slug", opts.seasonSlug);
    }
    if (opts.sinceIso) q = q.gte("occurred_at", opts.sinceIso);
    if (opts.endExclusiveIso) q = q.lt("occurred_at", opts.endExclusiveIso);
    const { data, error } = await q;
    if (error || !data?.length) break;
    for (const r of data as { user_id?: string | null }[]) {
      const id = r.user_id;
      if (id) seen.add(id);
    }
    if (data.length < pageSize) break;
  }
  return seen;
}

/** Every engagement event, oldest first. Used by the all-time admin view. */
export async function paginateAllEngagementRows(
  admin: SupabaseClient,
  opts?: { pageSize?: number; maxRows?: number }
): Promise<{ rows: EngagementRow[]; truncated: boolean }> {
  const pageSize = opts?.pageSize ?? 1000;
  const maxRows = opts?.maxRows ?? 250_000;
  const out: EngagementRow[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const to = Math.min(from + pageSize, maxRows) - 1;
    const { data, error } = await admin
      .from("engagement_events")
      .select("event_name, user_id, occurred_at")
      .neq("event_name", "site.issue")
      .order("occurred_at", { ascending: true })
      .range(from, to);
    if (error || !data?.length) return { rows: out, truncated: false };
    out.push(
      ...(data as Array<Omit<EngagementRow, "path">>).map((row) => ({
        ...row,
        path: null,
      }))
    );
    if (data.length < to - from + 1) return { rows: out, truncated: false };
  }
  return { rows: out, truncated: true };
}

export async function paginateContentEngagementRows(
  admin: SupabaseClient,
  sinceIso: string,
  opts?: { pageSize?: number; maxRows?: number }
): Promise<EngagementRow[]> {
  const pageSize = opts?.pageSize ?? 4000;
  const maxRows = opts?.maxRows ?? 120_000;
  const out: EngagementRow[] = [];
  for (let from = 0; from < maxRows; from += pageSize) {
    const to = from + pageSize - 1;
    const { data, error } = await admin
      .from("engagement_events")
      .select("event_name, user_id, occurred_at, path")
      .is("season_slug", null)
      .in("event_name", ["page.news_article_view", "page.event_results_view"])
      .gte("occurred_at", sinceIso)
      .order("occurred_at", { ascending: true })
      .range(from, to);
    if (error || !data?.length) break;
    out.push(...(data as EngagementRow[]));
    if (data.length < pageSize) break;
  }
  return out;
}
