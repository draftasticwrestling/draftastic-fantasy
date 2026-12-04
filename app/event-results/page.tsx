import Link from "next/link";
import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";

import {
  formatEventResultsListMetaLine,
  getEventLogoPath,
  getEventResultsCardTitle,
  getEventShowType,
  type EventShowFilter,
} from "@/lib/boxscore/eventShowHeader";
import type { EventListingRow } from "@/lib/event-results/listingQueries";
import { fetchCompletedEventsPage, fetchUpcomingEventsForListing } from "@/lib/event-results/listingQueries";
import { eventResultsHref } from "@/lib/event-results/eventResultsRoute";
import { BoxscoreAdminQuickLinks } from "@/app/components/BoxscoreAdminQuickLinks";
import { isWeeklyShow, weeklyShowPath } from "@/lib/event-results/showResultsHub";
import { absoluteUrl } from "@/lib/sitePublicOrigin";
import { CompletedEventResultsList } from "./CompletedEventResultsList";

import styles from "./event-results.module.css";

export const revalidate = 120;

function filterLabel(f: EventShowFilter): string {
  if (f === "raw") return "Raw";
  if (f === "smackdown") return "SmackDown";
  if (f === "nxt") return "NXT";
  if (f === "main-event") return "Main Event";
  return "PLEs";
}

function parseShowFilter(show: string | undefined): EventShowFilter | null {
  if (show === "raw" || show === "smackdown" || show === "nxt" || show === "ple" || show === "main-event") {
    return show;
  }
  return null;
}

function buildListingHref(tab: "completed" | "upcoming", show: EventShowFilter | null): string {
  const p = new URLSearchParams();
  if (tab === "upcoming") p.set("tab", "upcoming");
  if (show) p.set("show", show);
  const q = p.toString();
  return q ? `/event-results?${q}` : "/event-results";
}

type Search = { show?: string; tab?: string };

export async function generateMetadata({ searchParams }: { searchParams: Promise<Search> }): Promise<Metadata> {
  const sp = await searchParams;
  if (sp?.show && isWeeklyShow(sp.show)) permanentRedirect(weeklyShowPath(sp.show));
  const filter = parseShowFilter(sp?.show);
  const tab = sp?.tab === "upcoming" ? "upcoming" : "completed";
  const path = buildListingHref(tab, filter);
  if (filter) {
    const label = filterLabel(filter);
    const phrase = filter === "ple" ? "PLE results" : `${label} results`;
    const title = `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)} — Draftastic`;
    const description = `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)} for WWE shows, listed by date. Open a night for the match card, winners, methods, title changes, and fantasy points.`;
    return {
      title: { absolute: title },
      description,
      keywords: [phrase.toLowerCase(), `wwe ${phrase.toLowerCase()}`, "wwe results"],
      alternates: { canonical: absoluteUrl(path) },
    };
  }
  const description =
    "Raw results, SmackDown results, NXT results, and Main Event results. Open tonight, last night, or this week, or pick a date for the match card.";
  return {
    title: { absolute: "WWE Event Results — Draftastic" },
    description,
    keywords: [
      "wwe results",
      "raw results",
      "raw results tonight",
      "smackdown results",
      "nxt results",
      "main event results",
    ],
    alternates: { canonical: absoluteUrl("/event-results") },
  };
}

export default async function EventResultsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  if (sp?.show && isWeeklyShow(sp.show)) permanentRedirect(weeklyShowPath(sp.show));
  const showParam = sp?.show;
  const filter: EventShowFilter | null =
    showParam === "raw" || showParam === "smackdown" || showParam === "ple" || showParam === "main-event"
      ? showParam
      : null;
  const tab: "completed" | "upcoming" = sp?.tab === "upcoming" ? "upcoming" : "completed";

  let completedInitial: EventListingRow[] = [];
  let completedHasMore = false;
  let upcomingRows: EventListingRow[] = [];
  if (tab === "completed") {
    const page = await fetchCompletedEventsPage(0, 50);
    completedInitial = page.events;
    completedHasMore = page.hasMore;
  } else {
    upcomingRows = await fetchUpcomingEventsForListing(80);
  }

  const list =
    tab === "upcoming" && filter ? upcomingRows.filter((e) => getEventShowType(e) === filter) : upcomingRows;
  const heroTitle = filter
    ? filter === "ple"
      ? "PLE Results"
      : `${filterLabel(filter)} Results`
    : "WWE Event Results";

  return (
    <main className={styles.pageRoot}>
      <div className={styles.inner}>
        <div className={styles.backRow}>
          <Link href="/" className={styles.backLink}>
            ← Home
          </Link>
        </div>
        <BoxscoreAdminQuickLinks />

        <header className={styles.hero}>
          <h1 className={styles.heroH1}>{heroTitle}</h1>
          <p className={styles.heroBody}>
            Match cards, winners, and fantasy points for Raw, SmackDown, NXT, Main Event, and premium live events.
          </p>
        </header>

        <div className={styles.primaryToggleRow}>
          <Link
            href={buildListingHref("completed", filter)}
            className={`${styles.primaryPill} ${tab === "completed" ? styles.primaryPillActive : styles.primaryPillInactive}`}
          >
            Completed Events
          </Link>
          <Link
            href={buildListingHref("upcoming", filter)}
            className={`${styles.primaryPill} ${tab === "upcoming" ? styles.primaryPillActive : styles.primaryPillInactive}`}
          >
            Upcoming Events
          </Link>
        </div>

        <div className={styles.filterRow}>
          <Link
            href={buildListingHref(tab, null)}
            className={`${styles.filterPill} ${filter == null ? styles.filterPillActive : ""}`}
          >
            All
          </Link>
          {(["raw", "smackdown", "nxt", "main-event"] as const).map((key) => (
            <Link key={key} href={weeklyShowPath(key)} className={styles.filterPill}>
              {filterLabel(key)}
            </Link>
          ))}
          <Link
            href={buildListingHref(tab, "ple")}
            className={`${styles.filterPill} ${filter === "ple" ? styles.filterPillActive : ""}`}
          >
            PLEs
          </Link>
        </div>

        {tab === "completed" && completedInitial.length === 0 && (
          <p className={styles.emptyText}>
            No completed events in the list yet. When shows are marked completed on{" "}
            <a href="https://prowrestlingboxscore.com" target="_blank" rel="noopener noreferrer" style={{ color: "#c6a04f" }}>
              prowrestlingboxscore.com
            </a>
            , they appear here with fantasy scoring.
          </p>
        )}

        {tab === "completed" && completedInitial.length > 0 && (
          <CompletedEventResultsList
            initialEvents={completedInitial}
            initialHasMore={completedHasMore}
            showFilter={filter}
          />
        )}

        {tab === "upcoming" && upcomingRows.length === 0 && (
          <p className={styles.emptyText}>
            No upcoming WWE events in the forward window, or upcoming rows are already marked completed.
          </p>
        )}

        {tab === "upcoming" && upcomingRows.length > 0 && filter && list.length > 0 && (
          <p className={styles.filterHint}>
            Showing <strong style={{ color: "#ccc" }}>{filterLabel(filter)}</strong> only · {list.length} event
            {list.length === 1 ? "" : "s"}
          </p>
        )}

        {tab === "upcoming" && upcomingRows.length > 0 && list.length === 0 && filter && (
          <p className={styles.emptyText}>
            No upcoming {filterLabel(filter)} events match this filter.
          </p>
        )}

        {tab === "upcoming" && list.length > 0 && (
          <ul className={styles.cardList}>
            {list.map((event) => {
              const title = getEventResultsCardTitle(event);
              const meta = formatEventResultsListMetaLine(event);
              const logoSrc = getEventLogoPath(event.name, event.id);
              const href = eventResultsHref(event);
              return (
                <li key={event.id}>
                  <Link href={href} className={styles.cardLink}>
                    <div className={styles.cardLogoWrap}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={logoSrc} alt="" className={styles.cardLogo} width={56} height={48} />
                    </div>
                    <div className={styles.cardText}>
                      <h2 className={styles.cardTitle}>{title}</h2>
                      {meta ? <p className={styles.cardMeta}>{meta}</p> : null}
                      <p className={styles.upcomingHint}>Scheduled · fantasy scoring after the show airs</p>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </main>
  );
}
