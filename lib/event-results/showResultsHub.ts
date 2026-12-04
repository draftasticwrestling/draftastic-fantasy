import { cache } from "react";
import type { Metadata } from "next";

import {
  buildEventResultsHeading,
  getEventShowType,
  resultsThisWeekRange,
  resultsTodayYmd,
} from "@/lib/boxscore/eventShowHeader";
import { fetchEventsBetween, type EventListingRow } from "@/lib/event-results/listingQueries";
import { eventResultsHref } from "@/lib/event-results/eventResultsRoute";
import { absoluteUrl } from "@/lib/sitePublicOrigin";
import { SEO_DEFAULT_OG_IMAGE_PATH, SEO_SITE_NAME } from "@/lib/seoDefaults";

export type WeeklyShow = "raw" | "smackdown" | "nxt" | "main-event";

export const WEEKLY_SHOW_LABEL: Record<WeeklyShow, string> = {
  raw: "Raw",
  smackdown: "SmackDown",
  nxt: "NXT",
  "main-event": "Main Event",
};

export function isWeeklyShow(value: string): value is WeeklyShow {
  return value === "raw" || value === "smackdown" || value === "nxt" || value === "main-event";
}

export function weeklyShowPath(show: WeeklyShow): string {
  return `/event-results/${show}`;
}

function shiftYmd(ymd: string, days: number): string {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function ymdOf(event: EventListingRow): string {
  return (event.date ?? "").slice(0, 10);
}

export type ShowResultsModel = {
  show: WeeklyShow;
  label: string;
  phrase: string;
  headline: string;
  description: string;
  tonight: EventListingRow | null;
  lastNight: EventListingRow | null;
  thisWeek: EventListingRow[];
  next: EventListingRow | null;
  recent: EventListingRow[];
};

function hubDescription(
  phrase: string,
  tonight: EventListingRow | null,
  lastNight: EventListingRow | null,
  thisWeek: EventListingRow[]
): string {
  const parts: string[] = [];
  if (tonight) parts.push(`${phrase} tonight`);
  if (lastNight) parts.push(`${phrase} last night`);
  if (thisWeek.length > 0) parts.push(`${phrase} this week`);
  if (parts.length === 0) parts.push(phrase);
  const lead = `${parts.join(". ")}.`;
  const sentence = `${lead.charAt(0).toUpperCase()}${lead.slice(1)} Match cards, winners, and fantasy points.`;
  return sentence.length <= 160 ? sentence : `${lead.charAt(0).toUpperCase()}${lead.slice(1)}`;
}

export const loadShowResults = cache(async (show: WeeklyShow): Promise<ShowResultsModel> => {
  const label = WEEKLY_SHOW_LABEL[show];
  const phrase = `${label} results`;
  const today = resultsTodayYmd();
  const yesterday = shiftYmd(today, -1);
  const week = resultsThisWeekRange();
  const rows = await fetchEventsBetween(shiftYmd(today, -120), shiftYmd(week.end, 21));
  const mine = rows.filter((event) => getEventShowType(event) === show);
  const tonight = mine.find((event) => ymdOf(event) === today) ?? null;
  const lastNight = mine.find((event) => ymdOf(event) === yesterday) ?? null;
  const thisWeek = mine
    .filter((event) => {
      const ymd = ymdOf(event);
      return ymd >= week.start && ymd <= week.end;
    })
    .sort((a, b) => ymdOf(a).localeCompare(ymdOf(b)));
  const next =
    mine
      .filter((event) => ymdOf(event) > today)
      .sort((a, b) => ymdOf(a).localeCompare(ymdOf(b)))[0] ?? null;
  const recent = [...mine]
    .filter((event) => (event.status || "").toLowerCase() === "completed")
    .filter((event) => !thisWeek.some((weekEvent) => weekEvent.id === event.id))
    .sort((a, b) => ymdOf(b).localeCompare(ymdOf(a)))
    .slice(0, 12);

  const headline = tonight
    ? `${label} Results Tonight`
    : lastNight
      ? `${label} Results Last Night`
      : thisWeek.length > 0
        ? `${label} Results This Week`
        : `${label} Results`;

  return {
    show,
    label,
    phrase,
    headline,
    description: hubDescription(phrase, tonight, lastNight, thisWeek),
    tonight,
    lastNight,
    thisWeek,
    next,
    recent,
  };
});

export async function showResultsMetadata(show: WeeklyShow): Promise<Metadata> {
  const model = await loadShowResults(show);
  const title = `${model.headline} — Draftastic`;
  const phrase = model.phrase.toLowerCase();
  const canonical = absoluteUrl(weeklyShowPath(show));
  return {
    title: { absolute: title.length <= 60 ? title : model.headline },
    description: model.description,
    keywords: [phrase, `${phrase} tonight`, `${phrase} last night`, `${phrase} this week`, `wwe ${phrase}`],
    alternates: { canonical },
    openGraph: {
      type: "website",
      title: title.length <= 60 ? title : model.headline,
      description: model.description,
      url: canonical,
      siteName: SEO_SITE_NAME,
      images: [{ url: SEO_DEFAULT_OG_IMAGE_PATH, alt: model.headline }],
    },
  };
}

export function showResultsJsonLd(model: ShowResultsModel): Record<string, unknown> {
  const url = absoluteUrl(weeklyShowPath(model.show));
  const items = model.thisWeek.length > 0 ? model.thisWeek : model.recent.slice(0, 8);
  const listName = model.thisWeek.length > 0 ? `${model.phrase} this week` : model.phrase;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: model.headline,
        description: model.description,
        url,
      },
      {
        "@type": "ItemList",
        name: listName,
        numberOfItems: items.length,
        itemListElement: items.map((event, index) => ({
          "@type": "ListItem",
          position: index + 1,
          name: buildEventResultsHeading(event),
          url: absoluteUrl(eventResultsHref(event)),
        })),
      },
    ],
  };
}
