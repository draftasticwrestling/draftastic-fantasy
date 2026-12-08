import { NextResponse } from "next/server";
import { getServerAuth } from "@/lib/supabase/serverAuth";
import { recordEngagementEvent } from "@/lib/engagementEvents";
import {
  pageAreaForPath,
  recordCrawlerHit,
  sanitizeVisitorKey,
  trafficContextFromRequest,
} from "@/lib/engagementTraffic";

function normalizePath(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "/";
  if (raw.startsWith("http://") || raw.startsWith("https://")) {
    try {
      return new URL(raw).pathname || "/";
    } catch {
      return "/";
    }
  }
  return raw.startsWith("/") ? raw : `/${raw}`;
}

export async function POST(request: Request) {
  const { supabase, user } = await getServerAuth();
  const body = (await request.json().catch(() => ({}))) as {
    path?: string;
    newSession?: boolean;
    visitorKey?: string;
  };
  const path = normalizePath(body.path);
  const traffic = trafficContextFromRequest(request);
  if (traffic.crawler) {
    await recordCrawlerHit(traffic.country);
    return NextResponse.json({ ok: true });
  }

  const visitorKey = sanitizeVisitorKey(body.visitorKey);
  const area = pageAreaForPath(path);
  const metadata = {
    visitor_key: visitorKey,
    country: traffic.country,
    signed_in: Boolean(user),
    area,
  };

  if (!user) {
    await recordEngagementEvent({
      eventName: "page.visit",
      userId: null,
      path,
      metadata,
    });
    if (area === "results") {
      await recordEngagementEvent({
        eventName: "page.event_results_view",
        userId: null,
        path,
        metadata,
      });
    }
    return NextResponse.json({ ok: true });
  }

  let leagueId: string | null = null;
  let seasonSlug: string | null = null;
  const leagueMatch = path.match(/^\/leagues\/([^/]+)/);
  if (leagueMatch?.[1]) {
    const slug = decodeURIComponent(leagueMatch[1]);
    const { data: league } = await supabase
      .from("leagues")
      .select("id, season_slug")
      .eq("slug", slug)
      .maybeSingle();
    leagueId = ((league as { id?: string } | null)?.id ?? null) || null;
    seasonSlug = ((league as { season_slug?: string | null } | null)?.season_slug ?? null) || null;
  }

  await recordEngagementEvent({
    eventName: "page.logged_in_view",
    userId: user.id,
    leagueId,
    seasonSlug,
    path,
    metadata,
  });

  if (area === "results") {
    await recordEngagementEvent({
      eventName: "page.event_results_view",
      userId: user.id,
      path,
      metadata,
    });
  }

  if (body.newSession === true) {
    await recordEngagementEvent({
      eventName: "session.logged_in_start",
      userId: user.id,
      leagueId,
      seasonSlug,
      path,
      metadata,
    });
  }

  return NextResponse.json({ ok: true });
}
