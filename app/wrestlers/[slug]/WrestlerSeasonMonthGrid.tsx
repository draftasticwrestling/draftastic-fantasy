import Link from "next/link";
import type { SeasonMonthCell } from "@/lib/wrestlerSeasonMonthGrid";
import styles from "./WrestlerSeasonMonthGrid.module.css";

function formatGridPoints(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return String(rounded);
}

function cellHasResults(cell: SeasonMonthCell): boolean {
  return cell.wins > 0 || cell.losses > 0 || cell.points !== 0 || cell.heldTitle;
}

function cellLabel(cell: SeasonMonthCell): string {
  if (!cell.started) return `${cell.longLabel} ${cell.year}. No results yet.`;
  if (!cellHasResults(cell)) return `${cell.longLabel} ${cell.year}. No matches and no title.`;
  const record = `${cell.wins} ${cell.wins === 1 ? "win" : "wins"}, ${cell.losses} ${cell.losses === 1 ? "loss" : "losses"}`;
  const titles = cell.heldTitle ? ` Held ${cell.titles.join(", ")}.` : "";
  return `${cell.longLabel} ${cell.year}. ${record}. ${formatGridPoints(cell.points)} points.${titles}`;
}

function BeltMark() {
  return (
    <svg className={styles.belt} viewBox="0 0 32 14" aria-hidden>
      <rect x="0.5" y="5" width="31" height="4" rx="1" fill="#c9a227" />
      <rect x="6" y="2.5" width="5" height="9" rx="1" fill="#f3d98a" stroke="#8a6a12" strokeWidth="0.6" />
      <rect x="21" y="2.5" width="5" height="9" rx="1" fill="#f3d98a" stroke="#8a6a12" strokeWidth="0.6" />
      <circle cx="16" cy="7" r="5.2" fill="#f6e2a0" stroke="#8a6a12" strokeWidth="0.7" />
      <circle cx="16" cy="7" r="2" fill="#c9a227" />
    </svg>
  );
}

export function WrestlerSeasonMonthGrid({
  rangeLabel,
  cells,
  prevHref,
  prevLabel,
  nextHref,
  nextLabel,
}: {
  rangeLabel: string;
  cells: SeasonMonthCell[];
  prevHref: string | null;
  prevLabel: string | null;
  nextHref: string | null;
  nextLabel: string | null;
}) {
  return (
    <section className={styles.wrap} aria-label={`${rangeLabel} monthly results`}>
      <div className={styles.head}>
        <h2 className={styles.title}>{rangeLabel}</h2>
        <div className={styles.navs}>
          {prevHref && prevLabel ? (
            <Link className={styles.nav} href={prevHref}>
              ‹ {prevLabel}
            </Link>
          ) : null}
          {nextHref && nextLabel ? (
            <Link className={styles.nav} href={nextHref}>
              {nextLabel} ›
            </Link>
          ) : null}
        </div>
      </div>
      <div className={styles.grid}>
        {cells.map((cell) => {
          const showStats = cell.started && cellHasResults(cell);
          const monthClass = [styles.month, !cell.started ? styles.monthFuture : ""].filter(Boolean).join(" ");
          return (
            <div
              key={cell.key}
              className={cell.isCurrent ? `${styles.cell} ${styles.cellCurrent}` : styles.cell}
              role="group"
              aria-label={cellLabel(cell)}
              title={cell.heldTitle ? cell.titles.join(", ") : undefined}
            >
              <div className={styles.labelRow}>
                <span className={monthClass}>{cell.label}</span>
                {cell.heldTitle ? <BeltMark /> : null}
              </div>
              <div className={showStats ? styles.points : `${styles.points} ${styles.pointsEmpty}`}>
                {showStats ? formatGridPoints(cell.points) : "—"}
              </div>
              <span className={styles.record}>{showStats ? `${cell.wins}–${cell.losses}` : ""}</span>
            </div>
          );
        })}
      </div>
      <p className={styles.note}>
        Number = points that month · record = wins–losses · belt = held a title
      </p>
    </section>
  );
}
