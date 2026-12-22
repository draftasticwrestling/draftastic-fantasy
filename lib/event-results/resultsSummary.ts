import { replaceSlugsInString } from "@/lib/event-results/displayStrings";
import { parseParticipants } from "@/lib/scoring/parsers/participantParser.js";

const WWE_URL = "https://www.wwe.com/";

function cleanLabel(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (!text || text.toLowerCase() === "none") return "";
  return text;
}

const GENERIC_STIPULATIONS = new Set([
  "",
  "normal",
  "singles",
  "singles match",
  "standard",
  "standard match",
]);

export function plainEventResultLines(
  matches: unknown[] | null | undefined,
  slugToName: Map<string, string>
): string[] {
  const rows = (matches ?? [])
    .map((match, index) => ({ match, index }))
    .filter(
      (row): row is { match: Record<string, unknown>; index: number } =>
        !!row.match && typeof row.match === "object"
    );
  rows.sort((a, b) => {
    const ao = typeof a.match.order === "number" ? a.match.order : a.index + 1;
    const bo = typeof b.match.order === "number" ? b.match.order : b.index + 1;
    return ao - bo;
  });

  const lines: string[] = [];
  for (const { match } of rows) {
    const resultRaw = typeof match.result === "string" ? match.result.trim() : "";
    const participants = typeof match.participants === "string" ? match.participants.trim() : "";
    const base = resultRaw && resultRaw.toLowerCase() !== "no winner" ? resultRaw : participants;
    if (!base) continue;

    const title = cleanLabel(match.title);
    const stipSource =
      match.stipulation === "Custom/Other" && typeof match.customStipulation === "string"
        ? match.customStipulation
        : typeof match.stipulation === "string"
          ? match.stipulation
          : "";
    const stip = GENERIC_STIPULATIONS.has(stipSource.trim().toLowerCase()) ? "" : cleanLabel(stipSource);
    const extras = [title, stip].filter(Boolean);
    let line = replaceSlugsInString(base, slugToName).replace(/\s+/g, " ").trim();
    if (extras.length) line = `${line} (${extras.join(", ")})`;
    if (line) lines.push(line);
  }
  return lines;
}

/** Wrestlers on the card, in match order, for Event `performer`. */
export function eventCardPerformerNames(
  matches: unknown[] | null | undefined,
  slugToName: Map<string, string>
): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const match of matches ?? []) {
    if (!match || typeof match !== "object") continue;
    const row = match as { participants?: unknown; titleOutcome?: unknown; title_outcome?: unknown; method?: unknown };
    const outcome = String(row.titleOutcome ?? row.title_outcome ?? "").trim().toLowerCase();
    const method = String(row.method ?? "").trim().toLowerCase();
    if (outcome === "vacant" || method === "vacated") continue;
    const participants = row.participants;
    const parsed = parseParticipants(participants) as { type?: string; name?: string }[];
    for (const person of parsed) {
      if (person?.type === "team") continue;
      const raw = (person?.name ?? "").trim();
      if (!raw) continue;
      const display = replaceSlugsInString(raw, slugToName).replace(/\s+/g, " ").trim();
      const key = display.toLowerCase();
      if (!display || key === "none" || seen.has(key)) continue;
      seen.add(key);
      names.push(display);
      if (names.length >= 24) return names;
    }
  }
  return names;
}

/** Broadcast length used only when a start timestamp exists, so endDate stays after startDate. */
export function eventSchemaDateRange(input: {
  dateYmd: string | null;
  broadcastStart: string | null;
  show: "raw" | "smackdown" | "nxt" | "main-event" | "ple";
}): { startDate: string | null; endDate: string | null } {
  const hours = input.show === "ple" ? 4 : input.show === "main-event" ? 1 : input.show === "nxt" ? 2 : 3;
  const broadcast = input.broadcastStart?.trim() ?? "";
  if (broadcast) {
    const start = new Date(broadcast);
    if (!Number.isNaN(start.getTime())) {
      const end = new Date(start.getTime() + hours * 60 * 60 * 1000);
      return { startDate: start.toISOString(), endDate: end.toISOString() };
    }
  }
  if (input.dateYmd) return { startDate: input.dateYmd, endDate: input.dateYmd };
  return { startDate: null, endDate: null };
}

export function buildEventResultsJsonLd(input: {
  queryTitle: string;
  description: string;
  canonicalUrl: string;
  isoDate: string | null;
  endDate?: string | null;
  location: string | null;
  resultLines: string[];
  performerNames: string[];
  imageUrls: string[];
  homeUrl: string;
  resultsIndexUrl: string;
}): Record<string, unknown> {
  const location = input.location?.trim();
  const images = [...new Set(input.imageUrls.map((url) => url.trim()).filter(Boolean))];
  const performers = input.performerNames
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => ({ "@type": "Person", name }));
  const graph: Record<string, unknown>[] = [
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: input.homeUrl },
        { "@type": "ListItem", position: 2, name: "Event Results", item: input.resultsIndexUrl },
        { "@type": "ListItem", position: 3, name: input.queryTitle, item: input.canonicalUrl },
      ],
    },
    {
      "@type": "SportsEvent",
      name: input.queryTitle,
      ...(input.isoDate ? { startDate: input.isoDate } : {}),
      ...(input.endDate ? { endDate: input.endDate } : {}),
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      url: input.canonicalUrl,
      description: input.description,
      ...(images.length > 0 ? { image: images.length === 1 ? images[0] : images } : {}),
      ...(location && location.toLowerCase() !== "tbd"
        ? { location: { "@type": "Place", name: location, address: location } }
        : {}),
      organizer: { "@type": "SportsOrganization", name: "WWE", url: WWE_URL },
      performer:
        performers.length > 0
          ? performers
          : { "@type": "PerformingGroup", name: "WWE", url: WWE_URL },
      offers: {
        "@type": "Offer",
        url: input.canonicalUrl,
        price: "0",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
        ...(input.isoDate ? { validFrom: input.isoDate } : {}),
      },
    },
  ];

  if (input.resultLines.length > 0) {
    graph.push({
      "@type": "ItemList",
      name: `${input.queryTitle} match results`,
      numberOfItems: input.resultLines.length,
      itemListElement: input.resultLines.map((line, index) => ({
        "@type": "ListItem",
        position: index + 1,
        name: line,
      })),
    });
  }

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}
