/** Match a news story to a hub event card, or to one match on that card. */

export type HubArticleRef = {
  slug: string;
  title: string;
  excerpt: string | null;
};

export type HubMatchArticleTarget = {
  key: string;
  names: string[];
};

const WEEKLY_EVENT_NAMES = new Set([
  "raw",
  "wwe raw",
  "monday night raw",
  "smackdown",
  "wwe smackdown",
  "friday night smackdown",
  "nxt",
  "wwe nxt",
  "main event",
  "wwe main event",
]);

/** Second word of an NXT premium name, so "NXT TLC" is not treated as weekly NXT. */
const NXT_PREMIUM_WORDS = [
  "tlc",
  "deadline",
  "battleground",
  "heatwave",
  "halloween",
  "havoc",
  "vengeance",
  "roadblock",
  "homecoming",
  "mercy",
  "revenge",
  "showdown",
  "bash",
  "stand",
  "gold",
];

function articleText(article: HubArticleRef): string {
  return `${article.title}\n${article.excerpt ?? ""}`.toLowerCase();
}

const MONTH_NUMBERS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

function calendarYmd(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/** First calendar date written in a preview title or excerpt, as YYYY-MM-DD. */
export function previewDateInText(text: string): string | null {
  const months = Object.keys(MONTH_NUMBERS).join("|");
  const written = text.match(
    new RegExp(`\\b(${months})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,)?\\s+(\\d{4})\\b`, "i")
  );
  if (written) {
    const month = MONTH_NUMBERS[written[1].toLowerCase()];
    return calendarYmd(Number(written[3]), month, Number(written[2]));
  }
  const numeric = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (numeric) return calendarYmd(Number(numeric[3]), Number(numeric[1]), Number(numeric[2]));
  const iso = text.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (iso) return calendarYmd(Number(iso[1]), Number(iso[2]), Number(iso[3]));
  return null;
}

function isEventPreview(article: HubArticleRef): boolean {
  return /\bpreview\b/i.test(article.title);
}

/** Raw, SmackDown, NXT, and Main Event recur every week. Premium names do not. */
function isWeeklyEventName(eventName: string | null | undefined): boolean {
  const variants = eventNameVariants(eventName ?? "");
  return variants.length > 0 && variants.every((v) => WEEKLY_EVENT_NAMES.has(v));
}

/**
 * Weekly previews need the same calendar date, because "RAW" matches every Monday.
 * A one-off show such as NXT TLC can attach from the event name alone.
 */
function previewMatchesEvent(
  article: HubArticleRef,
  eventName: string | null | undefined,
  eventDate: string | null | undefined,
  text: string
): boolean {
  if (!isEventPreview(article)) return true;
  if (!eventNameInArticle(eventName, text)) return false;
  if (!isWeeklyEventName(eventName)) {
    const stated = previewDateInText(article.title) ?? previewDateInText(article.excerpt ?? "");
    if (!stated) return true;
    return stated === (eventDate ?? "").slice(0, 10);
  }
  const eventYmd = (eventDate ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(eventYmd)) return false;
  const stated = previewDateInText(article.title) ?? previewDateInText(article.excerpt ?? "");
  return stated === eventYmd;
}

function phraseIn(text: string, phrase: string): boolean {
  const p = phrase.trim().toLowerCase();
  if (p.length < 3) return false;
  const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "i").test(text);
}

function eventNameVariants(eventName: string): string[] {
  const name = eventName.trim().toLowerCase();
  const stripped = name.replace(/^wwe\s+/, "");
  return [...new Set([name, stripped].filter((v) => v.length >= 3))];
}

export function eventNameInArticle(eventName: string | null | undefined, text: string): boolean {
  const name = (eventName ?? "").trim();
  if (!name) return false;
  const variants = eventNameVariants(name);
  const matched = variants.filter((v) => phraseIn(text, v));
  if (matched.length === 0) return false;
  const weeklyOnly = matched.every((v) => WEEKLY_EVENT_NAMES.has(v));
  if (!weeklyOnly) return true;
  if (!matched.some((v) => v === "nxt" || v === "wwe nxt")) return true;
  for (const word of NXT_PREMIUM_WORDS) {
    if (phraseIn(text, `nxt ${word}`) && !name.toLowerCase().includes(word)) return false;
  }
  return true;
}

export function countWrestlerNamesInArticle(names: string[], text: string): number {
  const seen = new Set<string>();
  let count = 0;
  for (const name of names) {
    const norm = name.trim().toLowerCase();
    if (norm.length < 3 || seen.has(norm)) continue;
    if (!phraseIn(text, norm)) continue;
    seen.add(norm);
    count += 1;
  }
  return count;
}

/**
 * Newest articles win. A story that names two or more people in one match
 * attaches under that match. A story that names the show, and not one match,
 * attaches under the card.
 */
export function assignArticlesToEventCard(
  articles: HubArticleRef[],
  eventName: string | null | undefined,
  matches: HubMatchArticleTarget[],
  limits: { perMatch?: number; eventFooter?: number; eventDate?: string | null } = {}
): { byMatchKey: Map<string, HubArticleRef[]>; eventFooter: HubArticleRef[] } {
  const perMatch = limits.perMatch ?? 1;
  const eventCap = limits.eventFooter ?? 2;
  const byMatchKey = new Map<string, HubArticleRef[]>();
  const eventFooter: HubArticleRef[] = [];
  const used = new Set<string>();

  for (const article of articles) {
    if (used.has(article.slug)) continue;
    const text = articleText(article);
    if (!previewMatchesEvent(article, eventName, limits.eventDate, text)) continue;
    let bestKey: string | null = null;
    let bestCount = 1;
    for (const match of matches) {
      const count = countWrestlerNamesInArticle(match.names, text);
      if (count > bestCount) {
        bestCount = count;
        bestKey = match.key;
      }
    }
    if (bestKey) {
      const list = byMatchKey.get(bestKey) ?? [];
      if (list.length >= perMatch) continue;
      list.push(article);
      byMatchKey.set(bestKey, list);
      used.add(article.slug);
      continue;
    }
    if (eventFooter.length >= eventCap) continue;
    if (!eventNameInArticle(eventName, text)) continue;
    eventFooter.push(article);
    used.add(article.slug);
  }

  return { byMatchKey, eventFooter };
}
