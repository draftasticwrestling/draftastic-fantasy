import "server-only";

import { getAdminClient } from "@/lib/supabase/admin";

/**
 * UN Asia (eastern, south-eastern, southern, central, and western).
 * Used only to set those visits aside in the engagement panel, not to block the site.
 */
const ASIA_COUNTRY_CODES = new Set([
  "AF", "AM", "AZ", "BH", "BD", "BT", "BN", "KH", "CN", "CY", "GE", "HK", "IN", "ID", "IR", "IQ",
  "IL", "JP", "JO", "KZ", "KW", "KG", "LA", "LB", "MO", "MY", "MV", "MN", "MM", "NP", "KP", "OM",
  "PK", "PS", "PH", "QA", "SA", "SG", "KR", "LK", "SY", "TW", "TJ", "TH", "TL", "TR", "TM", "AE",
  "UZ", "VN", "YE",
]);

const CRAWLER_UA =
  /bot\b|spider|crawler|slurp|mediapartners|facebookexternal|headless|phantom|selenium|puppeteer|playwright|wget|curl\/|python-requests|go-http-client|java\/|libwww|httpclient|scrapy|ahrefs|semrush|mj12|dotbot|petalbot|bytespider|gptbot|claudebot|amazonbot|bingbot|googlebot|yandex|baiduspider|sogou|360spider|duckduckbot|applebot|embedly|quora|whatsapp|telegrambot|slackbot|discordbot|twitterbot|linkedinbot|pinterest|dataforseo|serpstat|seekport|megaindex|ccbot|imagesift|preview/i;

export type PageArea = "results" | "articles" | "how_it_works" | "wrestlers" | "leagues" | "home" | "other";

export function sanitizeVisitorKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim();
  if (!key || key.length > 80 || !/^[a-zA-Z0-9-]+$/.test(key)) return null;
  return key;
}

export function pageAreaForPath(path: string): PageArea {
  const p = path.split("?")[0]?.replace(/\/+$/, "") || "/";
  if (p === "/event-results" || p.startsWith("/event-results/")) return "results";
  if (p === "/news" || p.startsWith("/news/")) return "articles";
  if (p === "/how-it-works" || p.startsWith("/how-it-works/")) return "how_it_works";
  if (p === "/wrestlers" || p.startsWith("/wrestlers/")) return "wrestlers";
  if (p.startsWith("/leagues/")) return "leagues";
  if (p === "/" || p === "/fantasy" || p === "/play" || p === "/mock-draft") return "home";
  return "other";
}

export function isAsiaCountry(code: string | null | undefined): boolean {
  if (!code) return false;
  return ASIA_COUNTRY_CODES.has(code.toUpperCase());
}

export function isCrawlerUserAgent(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? "").trim();
  if (!ua || ua.length < 12) return true;
  return CRAWLER_UA.test(ua);
}

function countryFromHeaders(request: Request): string | null {
  const names = [
    "x-country",
    "x-nf-country",
    "x-vercel-ip-country",
    "cf-ipcountry",
    "cloudfront-viewer-country",
  ];
  for (const name of names) {
    const raw = request.headers.get(name)?.trim().toUpperCase() ?? "";
    if (/^[A-Z]{2}$/.test(raw) && raw !== "XX" && raw !== "T1") return raw;
  }
  const geoHeader = request.headers.get("x-nf-geo");
  if (geoHeader) {
    try {
      const parsed = JSON.parse(geoHeader) as { country?: { code?: string } | string };
      const code = typeof parsed.country === "string" ? parsed.country : parsed.country?.code;
      const normalized = (code ?? "").trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(normalized)) return normalized;
    } catch {
      /* ignore malformed geo */
    }
  }
  const geo = (request as Request & { geo?: { country?: string } }).geo?.country;
  const fromGeo = (geo ?? "").trim().toUpperCase();
  if (/^[A-Z]{2}$/.test(fromGeo)) return fromGeo;
  return null;
}

export function trafficContextFromRequest(request: Request): { crawler: boolean; country: string | null } {
  return {
    crawler: isCrawlerUserAgent(request.headers.get("user-agent")),
    country: countryFromHeaders(request),
  };
}

/** Count a crawler hit without storing a page view. Missing table is ignored. */
export async function recordCrawlerHit(country: string | null): Promise<void> {
  try {
    const admin = getAdminClient();
    if (!admin) return;
    const day = new Date().toISOString().slice(0, 10);
    const code = country ?? "";
    const rpc = await admin.rpc("engagement_bot_hit", { p_day: day, p_country: code });
    if (!rpc.error) return;
    const existing = await admin
      .from("engagement_bot_hits")
      .select("hits")
      .eq("day", day)
      .eq("country", code)
      .maybeSingle();
    if (existing.error) return;
    const hits = (existing.data as { hits?: number } | null)?.hits;
    if (typeof hits === "number") {
      await admin.from("engagement_bot_hits").update({ hits: hits + 1 }).eq("day", day).eq("country", code);
      return;
    }
    await admin.from("engagement_bot_hits").insert({ day, country: code, hits: 1 });
  } catch {
    /* crawler totals are optional */
  }
}
