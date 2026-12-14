/**
 * Boxscore-style event page header helpers (mirrors wrestling-boxscore App.jsx EventBoxScore).
 */

import {
  classifyEventType,
  EVENT_TYPES,
} from "@/lib/scoring/parsers/eventClassifier.js";
import { getEventLogoUrl } from "@/lib/howItWorksImages";
import { getMondayOfWeek, getSundayOfWeek } from "@/lib/fantasyWeekBounds";
import { getCivilYmdInPst } from "@/lib/pstCivilTime";

export type EventShowFilter = "raw" | "smackdown" | "nxt" | "main-event" | "ple";

/** Classify event for show filter: raw | smackdown | nxt weekly | ple (NXT PLEs and main-roster PLEs). */
export function getEventShowType(
  event: { name?: string | null; id?: string | null } | null | undefined
): EventShowFilter {
  if (!event) return "ple";
  const typed = classifyEventType(event.name ?? "", event.id ?? "");
  if (typed === EVENT_TYPES.RAW) return "raw";
  if (typed === EVENT_TYPES.SMACKDOWN) return "smackdown";
  if (typed === EVENT_TYPES.NXT) return "nxt";
  if (typed === EVENT_TYPES.MAIN_EVENT) return "main-event";
  return "ple";
}

const EVENT_LOGO_MAP: Record<string, string> = {
  raw: "raw_logo.png",
  smackdown: "smackdown_logo.png",
  "wrestlemania night 1": "wrestlemania_logo.png",
  "wrestlemania night 2": "wrestlemania_logo.png",
  "summer slam night 1": "summer_slam.png",
  "summer slam night 2": "summer_slam.png",
  "night of champions": "night_of_champions.png",
  "survivor series": "survivor_series.png",
  "saturday night's main event": "saturday_nights_main_event.png",
};

/**
 * Logo URL for an event card or header. Prefer `classifyEventType` + `/images/event-logos/` (same as hub
 * EventListBar); fall back to legacy `/images/*.png` names when type is unknown.
 */
export function getEventLogoPath(
  name: string | null | undefined,
  eventId?: string | null,
  eventType?: string | null
): string {
  const label = (name || eventType || "").trim();
  if (!label) return "/images/raw_logo.png";
  const typed = classifyEventType(label, eventId ?? "");
  const fromLogos = getEventLogoUrl(typed);
  if (fromLogos) return fromLogos;

  const key = label.toLowerCase();
  if (EVENT_LOGO_MAP[key]) return `/images/${EVENT_LOGO_MAP[key]}`;
  const auto = `${key.replace(/[^a-z0-9]+/g, "_").replace(/_+$/, "")}.png`;
  return `/images/${auto}`;
}

export function formatEventHeaderDateLong(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [y, m, d] = dateStr.split("-");
    const month = new Date(Number(y), Number(m) - 1, 1).toLocaleString("en-US", {
      month: "long",
    });
    return `${month} ${d}, ${y}`;
  }
  const dateObj = new Date(dateStr);
  if (Number.isNaN(dateObj.getTime())) return String(dateStr);
  return dateObj.toLocaleDateString("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

/** US numeric date people type into search, e.g. 11/30/2026. */
export function formatEventHeaderDateSlash(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  const iso = /^\d{4}-\d{2}-\d{2}/.exec(String(dateStr).trim())?.[0];
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  if (!year || !month || !day) return "";
  return `${month}/${day}/${year}`;
}

export function formatEventHeaderDateShort(dateStr: string | null | undefined): string {
  if (!dateStr) return "";
  let dateObj: Date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    const [year, month, day] = dateStr.split("-").map(Number);
    dateObj = new Date(year, month - 1, day);
  } else {
    dateObj = new Date(dateStr);
  }
  if (Number.isNaN(dateObj.getTime())) return "";
  return dateObj.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

function eventYmd(dateStr: string | null | undefined): string | null {
  if (!dateStr) return null;
  const match = String(dateStr).trim().match(/^(\d{4}-\d{2}-\d{2})/);
  return match?.[1] ?? null;
}

function shiftYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Today as YYYY-MM-DD in Pacific time, so "tonight" stays on the US show date. */
export function resultsTodayYmd(now = new Date()): string {
  return getCivilYmdInPst(now.getTime());
}

export function resultsThisWeekRange(now = new Date()): { start: string; end: string } {
  const start = getMondayOfWeek(resultsTodayYmd(now));
  return { start, end: getSundayOfWeek(start) };
}

function isTodayEvent(event: { date?: string | null }): boolean {
  const ymd = eventYmd(event?.date);
  return !!ymd && ymd === resultsTodayYmd();
}

function isYesterdayEvent(event: { date?: string | null }): boolean {
  const ymd = eventYmd(event?.date);
  return !!ymd && ymd === shiftYmd(resultsTodayYmd(), -1);
}

export function getEventDateRecency(event: { date?: string | null } | null | undefined): "last night" | "tonight" | null {
  if (!event?.date) return null;
  if (isYesterdayEvent(event)) return "last night";
  if (isTodayEvent(event)) return "tonight";
  return null;
}

export function formatBroadcastDateTime(isoTs: string | null | undefined): string {
  if (!isoTs) return "";
  const d = new Date(isoTs);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

export function buildTitleShow(event: { name?: string | null; id?: string | null }): string {
  if (classifyEventType(event.name ?? "", event.id ?? "") === EVENT_TYPES.JOHN_CENA_CLASSIC) {
    return "John Cena Classic";
  }
  const showType = getEventShowType(event);
  const showLabel =
    showType === "raw"
      ? "Raw"
      : showType === "smackdown"
        ? "SmackDown"
        : showType === "nxt"
          ? "NXT"
          : showType === "main-event"
            ? "Main Event"
            : null;
  return showLabel ? `WWE ${showLabel}` : `WWE ${(event.name || "").trim() || "Event"}`;
}

export function buildBrandPrefix(event: { name?: string | null }): string {
  const showType = getEventShowType(event);
  const showLabel =
    showType === "raw"
      ? "Raw"
      : showType === "smackdown"
        ? "SmackDown"
        : showType === "nxt"
          ? "NXT"
          : showType === "main-event"
            ? "Main Event"
            : null;
  return showLabel || (event.name || "").split(" ")[0] || "WWE";
}

/** Listing card title (Boxscore-style): RAW / SmackDown / full PLE or special event name. */
export function getEventResultsCardTitle(event: { name?: string | null }): string {
  const showType = getEventShowType(event);
  if (showType === "raw") return "RAW";
  if (showType === "smackdown") return "SmackDown";
  if (showType === "nxt") return "NXT";
  if (showType === "main-event") return "Main Event";
  const n = (event.name || "").trim();
  return n || "WWE Event";
}

/** One line under card title: March 27, 2026 — Pittsburgh, PA */
export function formatEventResultsListMetaLine(event: { date?: string | null; location?: string | null }): string {
  const datePart = formatEventHeaderDateLong(event.date);
  const loc = event.location?.trim();
  if (datePart && loc) return `${datePart} — ${loc}`;
  return datePart || loc || "";
}

/** Show name as people search it: "Raw", "SmackDown", or the PLE name. */
export function buildResultsShowPhrase(event: { name?: string | null }): string {
  const showType = getEventShowType(event);
  if (showType === "raw") return "Raw";
  if (showType === "smackdown") return "SmackDown";
  if (showType === "nxt") return "NXT";
  if (showType === "main-event") return "Main Event";
  return (event.name || "").trim() || "WWE";
}

/** Title and H1 for a dated search: "WWE Raw Results 11/30/2026". */
export function buildEventResultsQueryTitle(event: { name?: string | null; date?: string | null }): string {
  const show = buildTitleShow(event);
  const slash = formatEventHeaderDateSlash(event.date);
  return slash ? `${show} Results ${slash}` : `${show} Results`;
}

function usableEventLocation(location: string | null | undefined): string {
  const loc = location?.trim() ?? "";
  if (!loc || loc.toLowerCase() === "tbd") return "";
  return loc;
}

/**
 * Heading for a single show. Tonight and last night lead when that is the show date.
 * Other nights keep the numeric date: "WWE Raw Results 11/30/2026".
 */
export function buildEventResultsHeading(event: { name?: string | null; date?: string | null }): string {
  const phrase = buildResultsShowPhrase(event);
  const slash = formatEventHeaderDateSlash(event.date);
  const recency = getEventDateRecency(event);
  if (recency === "tonight") return slash ? `${phrase} Results Tonight — ${slash}` : `${phrase} Results Tonight`;
  if (recency === "last night") {
    return slash ? `${phrase} Results Last Night — ${slash}` : `${phrase} Results Last Night`;
  }
  return buildEventResultsQueryTitle(event);
}

/** Meta description and the sentence under the H1. Leads with the search phrase. */
export function buildEventHeaderMetaDescription(event: {
  name?: string | null;
  date?: string | null;
  location?: string | null;
}): string {
  const phrase = buildResultsShowPhrase(event);
  const slash = formatEventHeaderDateSlash(event.date);
  const longDate = formatEventHeaderDateLong(event.date);
  const recency = getEventDateRecency(event);
  const loc = usableEventLocation(event.location);
  const lead = recency
    ? `${phrase} results ${recency}${slash ? `, ${slash}` : ""}`
    : slash
      ? `${phrase} results ${slash}`
      : `${phrase} results`;
  const where = loc ? ` in ${loc}` : "";
  const dated = longDate ? ` (${longDate})` : "";
  const sentence = `${lead}${dated}. Full ${buildTitleShow(event)} match card${where}, with winners, methods, title changes, and fantasy points.`;
  if (sentence.length <= 160) return sentence;
  const shorter = `${lead}. Full ${buildTitleShow(event)} match card${where}, with winners, methods, and title changes.`;
  if (shorter.length <= 160) return shorter;
  return shorter.slice(0, 157).trimEnd() + "…";
}

export function buildEventSeoKeywords(event: { name?: string | null; date?: string | null }): string[] {
  const phrase = buildResultsShowPhrase(event).toLowerCase();
  const slash = formatEventHeaderDateSlash(event.date);
  const longDate = formatEventHeaderDateLong(event.date).toLowerCase();
  const recency = getEventDateRecency(event);
  const keys = [`${phrase} results`, `wwe ${phrase} results`];
  if (recency) keys.unshift(`${phrase} results ${recency}`);
  if (slash) keys.push(`${phrase} results ${slash}`);
  if (longDate) keys.push(`${phrase} results ${longDate}`);
  const ymd = eventYmd(event.date);
  const week = resultsThisWeekRange();
  if (ymd && ymd >= week.start && ymd <= week.end) keys.push(`${phrase} results this week`);
  return keys;
}

/** Browser tab title. Keeps the search phrase inside the first ~60 characters. */
export function buildEventSeoTitle(event: { name?: string | null; date?: string | null }): string {
  const core = buildEventResultsHeading(event);
  const branded = `${core} — Draftastic`;
  return branded.length <= 60 ? branded : core;
}
