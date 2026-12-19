import type { MetadataRoute } from "next";
import { listPublishedArticles } from "@/lib/articles";
import { getChampionshipHistoryDataset } from "@/lib/championshipData";
import { isChampionshipRetiredAsOf } from "@/lib/retiredChampionships.js";
import { buildEventResultsSlug } from "@/lib/event-results/eventResultsRoute";
import { absoluteUrl } from "@/lib/sitePublicOrigin";
import { supabase } from "@/lib/supabase";

export const revalidate = 3600;

const STATIC_PATHS: Array<{
  path: string;
  changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
  priority: number;
}> = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/fantasy", changeFrequency: "weekly", priority: 0.9 },
  { path: "/about-us", changeFrequency: "monthly", priority: 0.7 },
  { path: "/how-it-works", changeFrequency: "weekly", priority: 0.85 },
  { path: "/faq", changeFrequency: "monthly", priority: 0.7 },
  { path: "/mock-draft", changeFrequency: "weekly", priority: 0.8 },
  { path: "/points", changeFrequency: "monthly", priority: 0.75 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
  { path: "/beat-the-founders", changeFrequency: "daily", priority: 0.8 },
  { path: "/beat-the-founders/rules", changeFrequency: "monthly", priority: 0.4 },
  { path: "/contact-us", changeFrequency: "yearly", priority: 0.4 },
  { path: "/wrestlers", changeFrequency: "daily", priority: 0.85 },
  { path: "/statistics", changeFrequency: "daily", priority: 0.88 },
  { path: "/wrestlers/watch", changeFrequency: "weekly", priority: 0.5 },
  { path: "/wrestlers/waiver", changeFrequency: "weekly", priority: 0.5 },
  { path: "/wrestlers/added-dropped", changeFrequency: "weekly", priority: 0.5 },
  { path: "/championship", changeFrequency: "weekly", priority: 0.75 },
  { path: "/news", changeFrequency: "daily", priority: 0.8 },
  { path: "/event-results", changeFrequency: "daily", priority: 0.85 },
  { path: "/event-results/raw", changeFrequency: "daily", priority: 0.9 },
  { path: "/event-results/smackdown", changeFrequency: "daily", priority: 0.9 },
  { path: "/event-results/nxt", changeFrequency: "daily", priority: 0.9 },
  { path: "/event-results/main-event", changeFrequency: "daily", priority: 0.9 },
];

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = new Date();
  const entries: MetadataRoute.Sitemap = STATIC_PATHS.map(({ path, changeFrequency, priority }) => ({
    url: absoluteUrl(path),
    lastModified: now,
    changeFrequency,
    priority,
  }));

  try {
    const [{ data: wrestlerRows }, articles, champs, { data: eventRows }] = await Promise.all([
      supabase.from("wrestlers").select("id").order("name", { ascending: true }).limit(8000),
      listPublishedArticles(500),
      getChampionshipHistoryDataset(),
      supabase
        .from("events")
        .select("id, name, date")
        .eq("status", "completed")
        .not("date", "is", null)
        .order("date", { ascending: false })
        .limit(1500),
    ]);

    for (const w of wrestlerRows ?? []) {
      const id = (w as { id?: string }).id;
      if (!id) continue;
      const updated = (w as { updated_at?: string | null }).updated_at;
      entries.push({
        url: absoluteUrl(`/wrestlers/${encodeURIComponent(id)}`),
        lastModified: updated ? new Date(updated) : now,
        changeFrequency: "weekly",
        priority: 0.65,
      });
    }

    for (const a of articles) {
      entries.push({
        url: absoluteUrl(`/news/${encodeURIComponent(a.slug)}`),
        lastModified: a.updated_at ? new Date(a.updated_at) : a.published_at ? new Date(a.published_at) : now,
        changeFrequency: "weekly",
        priority: 0.7,
      });
    }

    for (const [slug, bucket] of champs.titleHistoryBySlug.entries()) {
      if (isChampionshipRetiredAsOf(slug) || isChampionshipRetiredAsOf(bucket.displayTitle)) continue;
      entries.push({
        url: absoluteUrl(`/championship/${encodeURIComponent(slug)}`),
        lastModified: now,
        changeFrequency: "weekly",
        priority: 0.6,
      });
    }

    for (const ev of eventRows ?? []) {
      const row = ev as { name?: string | null; date?: string | null; id?: string | null };
      const slug = buildEventResultsSlug(row);
      const iso = typeof row.date === "string" ? row.date.slice(0, 10) : "";
      const eventTime = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T12:00:00Z`).getTime() : NaN;
      const ageDays = Number.isNaN(eventTime) ? 999 : (now.getTime() - eventTime) / 86_400_000;
      const recent = ageDays >= -2 && ageDays <= 21;
      entries.push({
        url: absoluteUrl(`/event-results/${encodeURIComponent(slug)}`),
        lastModified: Number.isNaN(eventTime) ? now : new Date(eventTime),
        changeFrequency: recent ? "daily" : "weekly",
        priority: recent ? 0.9 : 0.65,
      });
    }
  } catch {
    /* static entries only if DB unavailable */
  }

  const byUrl = new Map<string, MetadataRoute.Sitemap[number]>();
  for (const e of entries) {
    byUrl.set(e.url, e);
  }
  return [...byUrl.values()];
}
