import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { EngagementPeriodBounds } from "@/lib/internalAdmin/engagementPeriods";
import { isAsiaCountry, pageAreaForPath, type PageArea } from "@/lib/engagementTraffic";

const BROWSE_EVENTS = ["page.visit", "page.logged_in_view", "page.news_article_view", "page.event_results_view"] as const;

const AREA_LABELS: { key: PageArea; label: string }[] = [
  { key: "results", label: "Results" },
  { key: "articles", label: "Article pages" },
  { key: "wrestlers", label: "Wrestlers" },
  { key: "leagues", label: "Leagues" },
  { key: "how_it_works", label: "How it works" },
  { key: "home", label: "Home and play" },
  { key: "other", label: "Other pages" },
];

export type AudienceColumn = {
  people: number;
  pageViews: number;
  results: number;
  articles: number;
  areas: { label: string; views: number }[];
  topPaths: { path: string; views: number }[];
  topArticles: { path: string; views: number }[];
};

export type VisitorComparisonReport = {
  signedIn: AudienceColumn;
  anonymous: AudienceColumn;
  asiaSignedInViews: number;
  asiaAnonymousViews: number;
  asiaSignedInPeople: number;
  asiaAnonymousPeople: number;
  unknownCountryViews: number;
  crawlerHits: number;
  crawlerTop: { country: string; hits: number }[];
  truncated: boolean;
};

type RawEvent = {
  event_name: string;
  user_id: string | null;
  path: string | null;
  metadata: Record<string, unknown> | null;
};

type Side = {
  people: Set<string>;
  pageViews: number;
  results: number;
  articles: number;
  areas: Map<PageArea, number>;
  paths: Map<string, number>;
  articlesPaths: Map<string, number>;
};

function emptySide(): Side {
  return {
    people: new Set(),
    pageViews: 0,
    results: 0,
    articles: 0,
    areas: new Map(),
    paths: new Map(),
    articlesPaths: new Map(),
  };
}

function countryOf(metadata: Record<string, unknown> | null): string | null {
  const raw = metadata?.country;
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
}

function personKey(row: RawEvent): string | null {
  if (row.user_id) return row.user_id;
  const key = row.metadata?.visitor_key;
  if (typeof key === "string" && key.trim()) return `v:${key.trim()}`;
  return null;
}

function bump(map: Map<string, number>, key: string) {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function topEntries(map: Map<string, number>, limit: number): { path: string; views: number }[] {
  return [...map.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([path, views]) => ({ path, views }));
}

function finish(side: Side): AudienceColumn {
  const areas = AREA_LABELS.map(({ key, label }) => ({ label, views: side.areas.get(key) ?? 0 })).filter(
    (row) => row.views > 0
  );
  return {
    people: side.people.size,
    pageViews: side.pageViews,
    results: side.results,
    articles: side.articles,
    areas,
    topPaths: topEntries(side.paths, 6),
    topArticles: topEntries(side.articlesPaths, 5),
  };
}

function withBounds<T extends { gte: (col: string, value: string) => T; lt: (col: string, value: string) => T }>(
  query: T,
  bounds: EngagementPeriodBounds
): T {
  let next = query;
  if (bounds.startInclusiveIso) next = next.gte("occurred_at", bounds.startInclusiveIso);
  if (bounds.endExclusiveIso) next = next.lt("occurred_at", bounds.endExclusiveIso);
  return next;
}

async function loadEvents(
  admin: SupabaseClient,
  bounds: EngagementPeriodBounds
): Promise<{ rows: RawEvent[]; truncated: boolean }> {
  const pageSize = 1000;
  const maxRows = 80000;
  let countQuery = admin
    .from("engagement_events")
    .select("id", { count: "exact", head: true })
    .in("event_name", [...BROWSE_EVENTS]);
  countQuery = withBounds(countQuery, bounds);
  const counted = await countQuery;
  const total = counted.count ?? 0;
  if (counted.error || total === 0) return { rows: [], truncated: false };

  const take = Math.min(total, maxRows);
  const starts: number[] = [];
  for (let from = 0; from < take; from += pageSize) starts.push(from);

  const rows: RawEvent[] = [];
  const batchSize = 8;
  for (let i = 0; i < starts.length; i += batchSize) {
    const batch = starts.slice(i, i + batchSize);
    const pages = await Promise.all(
      batch.map(async (from) => {
        let q = admin
          .from("engagement_events")
          .select("event_name, user_id, path, metadata")
          .in("event_name", [...BROWSE_EVENTS])
          .order("id", { ascending: true })
          .range(from, from + pageSize - 1);
        q = withBounds(q, bounds);
        const { data, error } = await q;
        if (error || !data) return [] as RawEvent[];
        return data as RawEvent[];
      })
    );
    for (const page of pages) rows.push(...page);
  }
  return { rows, truncated: total > maxRows };
}

async function loadCrawlerHits(
  admin: SupabaseClient,
  bounds: EngagementPeriodBounds
): Promise<{ hits: number; top: { country: string; hits: number }[] }> {
  let q = admin.from("engagement_bot_hits").select("country, hits, day");
  if (bounds.startInclusiveIso) q = q.gte("day", bounds.startInclusiveIso.slice(0, 10));
  if (bounds.endExclusiveIso) q = q.lt("day", bounds.endExclusiveIso.slice(0, 10));
  const { data, error } = await q.limit(2000);
  if (error || !data) return { hits: 0, top: [] };
  const byCountry = new Map<string, number>();
  let hits = 0;
  for (const row of data as { country?: string | null; hits?: number | null }[]) {
    const n = Number(row.hits ?? 0);
    if (!Number.isFinite(n) || n <= 0) continue;
    hits += n;
    const country = (row.country ?? "").trim().toUpperCase() || "Unknown";
    byCountry.set(country, (byCountry.get(country) ?? 0) + n);
  }
  const top = [...byCountry.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([country, count]) => ({ country, hits: count }));
  return { hits, top };
}

export async function getVisitorComparison(
  admin: SupabaseClient,
  bounds: EngagementPeriodBounds
): Promise<VisitorComparisonReport> {
  const [{ rows, truncated }, crawlers] = await Promise.all([
    loadEvents(admin, bounds),
    loadCrawlerHits(admin, bounds),
  ]);

  const signedIn = emptySide();
  const anonymous = emptySide();
  const asiaSigned = emptySide();
  const asiaAnon = emptySide();
  let unknownCountryViews = 0;

  for (const row of rows) {
    const country = countryOf(row.metadata);
    const asia = isAsiaCountry(country);
    const signed = Boolean(row.user_id);
    const side = asia ? (signed ? asiaSigned : asiaAnon) : signed ? signedIn : anonymous;
    const person = personKey(row);
    const path = (row.path ?? "").trim() || "/";

    if (person && (row.event_name === "page.visit" || row.event_name === "page.logged_in_view" || row.event_name === "page.news_article_view" || row.event_name === "page.event_results_view")) {
      side.people.add(person);
    }
    if (row.event_name === "page.news_article_view") {
      side.articles += 1;
      bump(side.articlesPaths, path);
    }
    if (row.event_name === "page.event_results_view") side.results += 1;

    const isBrowse =
      (signed && row.event_name === "page.logged_in_view") ||
      (!signed && row.event_name === "page.visit");
    if (!isBrowse) continue;

    side.pageViews += 1;
    const area = pageAreaForPath(path);
    side.areas.set(area, (side.areas.get(area) ?? 0) + 1);
    bump(side.paths, path);
    if (!asia && !country) unknownCountryViews += 1;
  }

  return {
    signedIn: finish(signedIn),
    anonymous: finish(anonymous),
    asiaSignedInViews: asiaSigned.pageViews,
    asiaAnonymousViews: asiaAnon.pageViews,
    asiaSignedInPeople: asiaSigned.people.size,
    asiaAnonymousPeople: asiaAnon.people.size,
    unknownCountryViews,
    crawlerHits: crawlers.hits,
    crawlerTop: crawlers.top,
    truncated,
  };
}
