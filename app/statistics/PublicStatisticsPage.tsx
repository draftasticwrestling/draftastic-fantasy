import Link from "next/link";
import { WrestlerMatchStatsDisclaimer } from "@/app/components/WrestlerMatchStatsDisclaimer";
import WrestlerList from "@/app/wrestlers/WrestlerList";
import { PLAY_PATH } from "@/lib/playFunnel";
import type { PublicWrestlerStatisticsResult } from "@/lib/publicWrestlerStatistics";

export function PublicStatisticsPage({ data }: { data: PublicWrestlerStatisticsResult }) {
  return (
    <main className="app-page public-statistics-page">
      <header className="public-statistics-hero">
        <div className="public-statistics-hero-copy">
          <p className="public-statistics-hero-eyebrow">Draftastic Fantasy</p>
          <h1 className="public-statistics-hero-title">Statistics</h1>
          <p className="public-statistics-hero-desc">
            Fantasy points, match records, and roster rates for the full wrestler pool. Filter by brand, gender, and
            period, or search by name. No account needed.
          </p>
        </div>
        <div className="public-statistics-hero-actions">
          <Link href={PLAY_PATH} className="public-statistics-cta">
            Play Now
          </Link>
          <div className="public-statistics-hero-links">
            <Link href="/how-it-works" className="public-statistics-hero-link">
              How fantasy works
            </Link>
            <Link href="/points" className="public-statistics-hero-link">
              Points system
            </Link>
          </div>
        </div>
      </header>

      <p style={{ color: "var(--color-text-muted)", marginBottom: 16, fontSize: 13 }}>
        Wrestlers ranked by fantasy points. Sorted by highest total first; you can re-sort by any column. % Ros. is the
        share of teams in active public and private leagues that currently have that wrestler rostered.
      </p>
      <WrestlerMatchStatsDisclaimer style={{ marginBottom: 24 }} />

      {data.computeFailed && (
        <p style={{ color: "var(--color-red)", marginBottom: 16, fontSize: 14 }}>
          Statistics didn&apos;t finish loading in time (server timeout or a temporary error).{" "}
          <Link href="/statistics" prefetch={false} className="app-link">
            Try this page again
          </Link>
          .
        </p>
      )}

      {data.error && (
        <p style={{ color: "var(--color-red)", marginBottom: 16 }}>Error loading wrestlers: {data.error}</p>
      )}

      {data.rows.length === 0 && !data.error && !data.computeFailed && (
        <p style={{ color: "var(--color-text-muted)" }}>No wrestlers in the database yet.</p>
      )}

      {data.rows.length > 0 && (
        <WrestlerList
          wrestlers={data.rows}
          defaultSortColumn="totalPoints"
          defaultSortDir="desc"
          defaultPointsPeriod="allTime"
          wrestlerProfileFrom="statistics"
          enableViewToggle
          includeNxtInDefaultRosterFilter
          showRosteredPercent={data.rosteredTeamTotal > 0}
          rosteredTeamTotal={data.rosteredTeamTotal}
          showNxtPointMarkers={false}
          hideFactionColumn
          hideSinceLeagueStartPeriod
          showMobileMatchRecord
        />
      )}
    </main>
  );
}
