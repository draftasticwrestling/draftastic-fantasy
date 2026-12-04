import Link from "next/link";

import {
  formatEventHeaderDateLong,
  formatEventResultsListMetaLine,
  getEventLogoPath,
  getEventResultsCardTitle,
} from "@/lib/boxscore/eventShowHeader";
import { eventResultsHref } from "@/lib/event-results/eventResultsRoute";
import type { EventListingRow } from "@/lib/event-results/listingQueries";
import {
  loadShowResults,
  showResultsJsonLd,
  type WeeklyShow,
} from "@/lib/event-results/showResultsHub";

import styles from "./event-results.module.css";

function ResultCards({ events }: { events: EventListingRow[] }) {
  return (
    <ul className={styles.cardList}>
      {events.map((event) => {
        const meta = formatEventResultsListMetaLine(event);
        return (
          <li key={event.id}>
            <Link href={eventResultsHref(event)} className={styles.cardLink}>
              <div className={styles.cardLogoWrap}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={getEventLogoPath(event.name, event.id)}
                  alt=""
                  className={styles.cardLogo}
                  width={56}
                  height={48}
                />
              </div>
              <div className={styles.cardText}>
                <h3 className={styles.cardTitle}>{getEventResultsCardTitle(event)}</h3>
                {meta ? <p className={styles.cardMeta}>{meta}</p> : null}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export async function ShowResultsHubPage({ show }: { show: WeeklyShow }) {
  const model = await loadShowResults(show);
  const jsonLd = JSON.stringify(showResultsJsonLd(model)).replace(/</g, "\\u003c");
  const nextDate = model.next ? formatEventHeaderDateLong(model.next.date) : "";

  return (
    <main className={styles.pageRoot}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <div className={styles.inner}>
        <div className={styles.backRow}>
          <Link href="/event-results" className={styles.backLink}>
            ← Event Results
          </Link>
        </div>
        <header className={styles.hero}>
          <h1 className={styles.heroH1}>{model.headline}</h1>
          <p className={styles.heroBody}>{model.description}</p>
        </header>

        <section className={styles.hubSection} aria-labelledby="results-this-week">
          <h2 id="results-this-week">{model.phrase} this week</h2>
          {model.thisWeek.length > 0 ? (
            <ResultCards events={model.thisWeek} />
          ) : (
            <p className={styles.emptyText}>
              No {model.phrase} this week
              {model.next && nextDate ? (
                <>
                  . Next:{" "}
                  <Link href={eventResultsHref(model.next)} className={styles.backLink}>
                    {getEventResultsCardTitle(model.next)}
                    {nextDate ? ` — ${nextDate}` : ""}
                  </Link>
                </>
              ) : (
                "."
              )}
            </p>
          )}
        </section>

        {model.recent.length > 0 ? (
          <section className={styles.hubSection} aria-labelledby="results-recent">
            <h2 id="results-recent">Recent {model.phrase}</h2>
            <ResultCards events={model.recent} />
          </section>
        ) : null}
      </div>
    </main>
  );
}
