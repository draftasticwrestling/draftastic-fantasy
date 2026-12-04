import { replaceSlugsInString } from "@/lib/event-results/displayStrings";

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

export function buildEventResultsJsonLd(input: {
  queryTitle: string;
  description: string;
  canonicalUrl: string;
  isoDate: string | null;
  location: string | null;
  resultLines: string[];
  homeUrl: string;
  resultsIndexUrl: string;
}): Record<string, unknown> {
  const location = input.location?.trim();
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
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      url: input.canonicalUrl,
      description: input.description,
      ...(location && location.toLowerCase() !== "tbd"
        ? { location: { "@type": "Place", name: location, address: location } }
        : {}),
      organizer: { "@type": "SportsOrganization", name: "WWE" },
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
