"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { normalizeWrestlerName } from "@/lib/scoring/parsers/participantParser.js";
import { EVENT_LOGO_URLS } from "@/lib/howItWorksImages";
import { WrestlerTableLegend } from "./WrestlerTableLegend";
import { passesGenderFilter } from "@/lib/wrestlerGenderFilter";
import { getNationalityFlagDisplay } from "@/lib/nationalityFlag";
import { wrestlerRosterFromBrand, type WrestlerRosterBucket } from "@/lib/wrestlerRosterFromBrand";
import WrestlerHeadshotImage from "@/app/components/WrestlerHeadshotImage";
import { SalaryCapTableAddDrop, WrestlerCardAddButton } from "./SalaryCapTableAddDrop";
import { SalaryCapTableActionsProvider } from "./SalaryCapTableActionsProvider";
import {
  isSalaryCapRosterActionsConfig,
  type SalaryCapRosterActionsConfig,
} from "@/lib/salaryCapRosterActionsTypes";
import { pointsPeriodMenuOptions } from "@/lib/wrestlerPointsPeriods";
import type { WrestlerPeriodStats } from "@/lib/wrestlerListPointWindows";

/** Mobile stats table: league action columns first, then the Statistics column order. */
function mobileStatsScrollGridTemplate(opts: {
  showRosteredPercent: boolean;
  showSalaryCapCost: boolean;
  showLeagueStatus: boolean;
}): string {
  return [
    ...(opts.showSalaryCapCost ? ["44px", "58px"] : []),
    ...(!opts.showSalaryCapCost && opts.showLeagueStatus ? ["108px"] : []),
    "42px",
    "32px",
    "26px",
    "26px",
    "24px",
    "38px",
    "38px",
    "36px",
    "36px",
    "40px",
    "40px",
    ...(opts.showRosteredPercent ? ["46px"] : []),
    "40px",
    "24px",
    "30px",
    "32px",
    "32px",
    "40px",
  ].join(" ");
}

/** Mobile list view: short roster labels (Raw / SD) per product request. */
function mobileListRosterAbbrev(bucket: WrestlerRosterBucket): string {
  if (bucket === "Raw") return "Raw";
  if (bucket === "SmackDown") return "SD";
  if (bucket === "NXT") return "NXT";
  if (bucket === "AAA") return "AAA";
  if (bucket === "Unassigned") return "—";
  if (bucket === "Celebrity Guests") return "Celeb";
  if (bucket === "Front Office") return "FO";
  if (bucket === "Alumni") return "Alum";
  return bucket;
}

export type WrestlerRow = {
  id: string;
  name: string | null;
  gender: string | null;
  brand: string | null;
  image_url?: string | null;
  dob?: string | null;
  /** Country name from Boxscore (matches `countries` list for flag). */
  nationality?: string | null;
  rsPoints?: number;
  plePoints?: number;
  beltPoints?: number;
  totalPoints?: number;
  /** Tracked NXT-event points that are intentionally not counted yet (season rules). */
  nxtPointsPending?: number;
  /** Road to SummerSlam: NXT-brand row — show * footnote on league-scoped point columns. */
  nxtRtsLeaguePoints?: boolean;
  /** Selected period includes NXT points for this wrestler. */
  hasNxtPointsSinceStart?: boolean;
  hasNxtPoints2025?: boolean;
  hasNxtPoints2026?: boolean;
  hasNxtPointsAllTime?: boolean;
  /** Selected period includes NXT match stats for this wrestler. */
  hasNxtStatsSinceStart?: boolean;
  hasNxtStats2025?: boolean;
  hasNxtStats2026?: boolean;
  hasNxtStatsAllTime?: boolean;
  /** Points for 2025 only (when points period filter is used). */
  rsPoints2025?: number;
  plePoints2025?: number;
  beltPoints2025?: number;
  totalPoints2025?: number;
  /** Points for 2026 only (when points period filter is used). */
  rsPoints2026?: number;
  plePoints2026?: number;
  beltPoints2026?: number;
  totalPoints2026?: number;
  /** Points across all completed events (when points period filter is used). */
  rsPointsAllTime?: number;
  plePointsAllTime?: number;
  beltPointsAllTime?: number;
  totalPointsAllTime?: number;
  /** Match stats (period-specific when period filter used). */
  mw?: number;
  win?: number;
  loss?: number;
  nc?: number;
  dqw?: number;
  dql?: number;
  mw2025?: number;
  win2025?: number;
  loss2025?: number;
  nc2025?: number;
  dqw2025?: number;
  dql2025?: number;
  mw2026?: number;
  win2026?: number;
  loss2026?: number;
  nc2026?: number;
  dqw2026?: number;
  dql2026?: number;
  mwAllTime?: number;
  winAllTime?: number;
  lossAllTime?: number;
  ncAllTime?: number;
  dqwAllTime?: number;
  dqlAllTime?: number;
  /** Last 90, last 365, and calendar years after 2026. 2025 and 2026 stay on the fields above. */
  periodStats?: Record<string, WrestlerPeriodStats>;
  /** Alter-ego persona text, e.g. "Also: El Grande Americano (from Jun 2025)" */
  personaDisplay?: string | null;
  /** Status from API (e.g. Injured, INJ). Used to show injury badge. */
  status?: string | null;
  /** Current championship(s) held, e.g. "WWE Championship" or "Raw Tag Team, US Championship". Shown under name. */
  currentChampionship?: string | null;
  /** Belt image URL for primary current title (shown in Titles column). */
  championBeltImageUrl?: string | null;
  /** Number of matches needing review on this wrestler's profile (all-time). When set, shown next to name on League Leaders. */
  unparsedCount?: number;
  /** Salary cap tier ($5–$25) for salary cap leagues. */
  salary_cap_cost?: number | null;
  /** Share of teams in active leagues that currently roster this wrestler (0–100). */
  rosteredPercent?: number | null;
  /** How many of those teams roster this wrestler. */
  rosteredTeamCount?: number | null;
};

/** True when status indicates injured (Injured, INJ, etc.). */
function isInjured(status: string | null | undefined): boolean {
  if (status == null || status === "") return false;
  const s = String(status).trim().toLowerCase();
  return s === "injured" || s === "inj";
}

export type PointsPeriod = "sinceStart" | "allTime" | "last90" | "last365" | `${number}`;

function isWindowPeriod(period: string): boolean {
  return period === "last90" || period === "last365" || (/^\d{4}$/.test(period) && period !== "2025" && period !== "2026");
}

/** Roster categories used for filter checkboxes. Order matches display. */
const ROSTER_CATEGORIES = [
  { value: "Raw", label: "Raw" },
  { value: "SmackDown", label: "SmackDown" },
  { value: "NXT", label: "NXT" },
  { value: "AAA", label: "AAA" },
  { value: "Front Office", label: "Front Office" },
  { value: "Celebrity Guests", label: "Celebrity Guests" },
  { value: "Alumni", label: "Alumni" },
  { value: "Unassigned", label: "Unassigned" },
  { value: "Other", label: "Other" },
] as const;

/** Salary-cap prices are one of these five tiers. */
const SALARY_CAP_VALUE_TIERS = [5, 10, 15, 20, 25] as const;

function allSalaryCapValues(): Set<number> {
  return new Set(SALARY_CAP_VALUE_TIERS);
}

/** A partial selection filters to those prices. Every tier selected means no value filter. */
function passesSalaryValueFilter(
  cost: number | null | undefined,
  included: ReadonlySet<number>
): boolean {
  if (included.size >= SALARY_CAP_VALUE_TIERS.length) return true;
  if (cost == null || !Number.isFinite(Number(cost))) return false;
  return included.has(Number(cost));
}

const ROSTER_ORDER = [
  "Raw",
  "SmackDown",
  "NXT",
  "AAA",
  "Front Office",
  "Celebrity Guests",
  "Alumni",
  "Unassigned",
  "Other",
] as const;

const BRAND_STYLES: Record<string, { bg: string; showBg: string; label: string }> = {
  Raw: { bg: "#8B1538", showBg: "#6B0F2A", label: "RAW" },
  SmackDown: { bg: "#0A2463", showBg: "#071A4A", label: "SD" },
  NXT: { bg: "#2C2C2C", showBg: "#1a1a1a", label: "NXT" },
  AAA: { bg: "#222222", showBg: "#151515", label: "AAA" },
  "Front Office": { bg: "#4a4a4a", showBg: "#3a3a3a", label: "FRONT OFFICE" },
  "Celebrity Guests": { bg: "#3d3d3d", showBg: "#2d2d2d", label: "CELEBRITY" },
  Alumni: { bg: "#3d3d3d", showBg: "#2d2d2d", label: "ALUMNI" },
  Unassigned: { bg: "#5c5c5c", showBg: "#4c4c4c", label: "UNASSIGNED" },
  Other: { bg: "#3d3d3d", showBg: "#2d2d2d", label: "OTHER" },
};

/** Brand logo URLs for use in the roster column (League Leaders / Free Agents). */
const BRAND_LOGO_URLS: Record<string, string | undefined> = {
  Raw: EVENT_LOGO_URLS.raw,
  SmackDown: EVENT_LOGO_URLS.smackdown,
  NXT: EVENT_LOGO_URLS.nxt,
  AAA: EVENT_LOGO_URLS.aaa,
};

function normalizeGender(g: string | null): string {
  if (!g) return "—";
  const lower = String(g).toLowerCase();
  if (lower === "male" || lower === "m") return "M";
  if (lower === "female" || lower === "f") return "F";
  return "—";
}

function BoxscoreCardIdentity({
  gender,
  nationality,
}: {
  gender: string | null;
  nationality: string | null | undefined;
}) {
  const flag = getNationalityFlagDisplay(nationality);
  return (
    <div className="wrestlers-boxscore-card-identity" aria-label="Gender, nationality">
      <span className="wrestlers-boxscore-card-identity-segment">{normalizeGender(gender)}</span>
      {flag && (
        <>
          <span className="wrestlers-boxscore-card-identity-sep" aria-hidden>
            ·
          </span>
          <span className="wrestlers-boxscore-card-identity-segment wrestlers-boxscore-card-identity-flag" title={flag.label}>
            {flag.kind === "emoji" ? (
              <span role="img" aria-label={flag.label}>
                {flag.emoji}
              </span>
            ) : (
              <img src={flag.src} alt="" className="wrestlers-boxscore-card-flag-img" width={20} height={15} />
            )}
          </span>
        </>
      )}
    </div>
  );
}

function calculateAge(dob: string | null | undefined): number | null {
  if (!dob || !dob.trim()) return null;
  const date = new Date(dob);
  if (isNaN(date.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - date.getFullYear();
  const m = today.getMonth() - date.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < date.getDate())) age--;
  return age >= 0 ? age : null;
}

/** Table/card display: up to 2 decimal places, trim trailing zeros (weekly belt = ¼ monthly, etc.). */
function formatFantasyPoints(n: number): string {
  if (!Number.isFinite(n)) return "—";
  const rounded = Math.round(n * 100) / 100;
  if (Object.is(rounded, -0)) return "0";
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(2).replace(/\.?0+$/, "");
}

/** Superscript * for RTS league table: NXT-brand wrestlers; tooltip when extra NXT-only points exist. */
function RtsNxtPointSuffix({ w }: { w: WrestlerRow }) {
  if (!w.nxtRtsLeaguePoints) return null;
  const pending = w.nxtPointsPending ?? 0;
  const title =
    pending > 0
      ? `Also tracked from NXT events and belts (not counted in this league): +${formatFantasyPoints(pending)}. Shown value counts Raw, SmackDown, and non-NXT PLEs only.`
      : "Road to SummerSlam: counts toward the league from Raw, SmackDown, and non-NXT PLEs only. NXT show points are tracked on profiles and event results.";
  return (
    <sup
      title={title}
      style={{ fontSize: "0.8em", fontWeight: 700, color: "var(--color-text-muted)", marginLeft: 1, cursor: "help" }}
      aria-hidden
    >
      *
    </sup>
  );
}

function hasNxtPointsInPeriod(w: WrestlerRow, period: PointsPeriod): boolean {
  if (isWindowPeriod(period)) return Boolean(w.periodStats?.[period]?.hasNxtPoints);
  if (period === "2025") return Boolean(w.hasNxtPoints2025);
  if (period === "2026") return Boolean(w.hasNxtPoints2026);
  if (period === "allTime") return Boolean(w.hasNxtPointsAllTime);
  return Boolean(w.hasNxtPointsSinceStart);
}

function hasNxtStatsInPeriod(w: WrestlerRow, period: PointsPeriod): boolean {
  if (isWindowPeriod(period)) return Boolean(w.periodStats?.[period]?.hasNxtStats);
  if (period === "2025") return Boolean(w.hasNxtStats2025);
  if (period === "2026") return Boolean(w.hasNxtStats2026);
  if (period === "allTime") return Boolean(w.hasNxtStatsAllTime);
  return Boolean(w.hasNxtStatsSinceStart);
}

function NxtInclusionSuffix({
  w,
  period,
  mode,
  enabled = true,
}: {
  w: WrestlerRow;
  period: PointsPeriod;
  mode: "points" | "stats" | "ppm";
  enabled?: boolean;
}) {
  if (!enabled) return null;
  const points = hasNxtPointsInPeriod(w, period);
  const stats = hasNxtStatsInPeriod(w, period);
  const show = points;
  if (!show) return null;
  return (
    <sup
      title={
        mode === "stats" && stats
          ? "This wrestler has NXT match stats in this period; * indicates NXT points are included."
          : "Includes NXT event point contributions in this period."
      }
      style={{ fontSize: "0.8em", fontWeight: 700, color: "var(--color-text-muted)", marginLeft: 1, cursor: "help" }}
      aria-hidden
    >
      *
    </sup>
  );
}

function byName(a: WrestlerRow, b: WrestlerRow) {
  const na = (a.name || a.id).toLowerCase();
  const nb = (b.name || b.id).toLowerCase();
  return na.localeCompare(nb);
}

/** Get effective point values for display/sort based on selected period. */
function getPointsForPeriod(w: WrestlerRow, period: PointsPeriod) {
  if (isWindowPeriod(period)) {
    const stats = w.periodStats?.[period];
    return {
      rsPoints: stats?.rsPoints ?? 0,
      plePoints: stats?.plePoints ?? 0,
      beltPoints: stats?.beltPoints ?? 0,
      totalPoints: stats?.totalPoints ?? 0,
    };
  }
  if (period === "2025") {
    return {
      rsPoints: w.rsPoints2025 ?? 0,
      plePoints: w.plePoints2025 ?? 0,
      beltPoints: w.beltPoints2025 ?? 0,
      totalPoints: w.totalPoints2025 ?? 0,
    };
  }
  if (period === "2026") {
    return {
      rsPoints: w.rsPoints2026 ?? 0,
      plePoints: w.plePoints2026 ?? 0,
      beltPoints: w.beltPoints2026 ?? 0,
      totalPoints: w.totalPoints2026 ?? 0,
    };
  }
  if (period === "allTime") {
    return {
      rsPoints: w.rsPointsAllTime ?? 0,
      plePoints: w.plePointsAllTime ?? 0,
      beltPoints: w.beltPointsAllTime ?? 0,
      totalPoints: w.totalPointsAllTime ?? 0,
    };
  }
  return {
    rsPoints: w.rsPoints ?? 0,
    plePoints: w.plePoints ?? 0,
    beltPoints: w.beltPoints ?? 0,
    totalPoints: w.totalPoints ?? 0,
  };
}

/** Get effective match stats for display/sort based on selected period. */
function getMatchStatsForPeriod(w: WrestlerRow, period: PointsPeriod) {
  if (isWindowPeriod(period)) {
    const stats = w.periodStats?.[period];
    return {
      mw: stats?.mw ?? 0,
      win: stats?.win ?? 0,
      loss: stats?.loss ?? 0,
      nc: stats?.nc ?? 0,
      dqw: stats?.dqw ?? 0,
      dql: stats?.dql ?? 0,
    };
  }
  if (period === "2025") {
    return { mw: w.mw2025 ?? 0, win: w.win2025 ?? 0, loss: w.loss2025 ?? 0, nc: w.nc2025 ?? 0, dqw: w.dqw2025 ?? 0, dql: w.dql2025 ?? 0 };
  }
  if (period === "2026") {
    return { mw: w.mw2026 ?? 0, win: w.win2026 ?? 0, loss: w.loss2026 ?? 0, nc: w.nc2026 ?? 0, dqw: w.dqw2026 ?? 0, dql: w.dql2026 ?? 0 };
  }
  if (period === "allTime") {
    return { mw: w.mwAllTime ?? 0, win: w.winAllTime ?? 0, loss: w.lossAllTime ?? 0, nc: w.ncAllTime ?? 0, dqw: w.dqwAllTime ?? 0, dql: w.dqlAllTime ?? 0 };
  }
  return { mw: w.mw ?? 0, win: w.win ?? 0, loss: w.loss ?? 0, nc: w.nc ?? 0, dqw: w.dqw ?? 0, dql: w.dql ?? 0 };
}

export type SortColumn =
  | "roster"
  | "rank"
  | "name"
  | "gender"
  | "age"
  | "salaryCapCost"
  | "rsPoints"
  | "plePoints"
  | "beltPoints"
  | "totalPoints"
  | "ppm"
  | "mw"
  | "win"
  | "winPct"
  | "loss"
  | "lossPct"
  | "nc"
  | "dqw"
  | "dql"
  | "dqPct"
  | "rosteredPct";
type SortDir = "asc" | "desc";

function compare(a: WrestlerRow, b: WrestlerRow, col: SortColumn, dir: SortDir, period: PointsPeriod = "sinceStart"): number {
  const pa = getPointsForPeriod(a, period);
  const pb = getPointsForPeriod(b, period);
  const ma = getMatchStatsForPeriod(a, period);
  const mb = getMatchStatsForPeriod(b, period);
  let out = 0;
  switch (col) {
    case "roster": {
      const ra = wrestlerRosterFromBrand(a.brand);
      const rb = wrestlerRosterFromBrand(b.brand);
      const ia = ROSTER_ORDER.indexOf(ra as (typeof ROSTER_ORDER)[number]);
      const ib = ROSTER_ORDER.indexOf(rb as (typeof ROSTER_ORDER)[number]);
      out = ia - ib;
      break;
    }
    case "rank":
      out = pa.totalPoints - pb.totalPoints;
      break;
    case "name":
      out = byName(a, b);
      break;
    case "gender": {
      const ga = normalizeGender(a.gender);
      const gb = normalizeGender(b.gender);
      const order = (g: string) => (g === "M" ? 0 : g === "F" ? 1 : 2);
      out = order(ga) - order(gb);
      break;
    }
    case "age": {
      const ageA = calculateAge(a.dob) ?? -1;
      const ageB = calculateAge(b.dob) ?? -1;
      out = ageA - ageB;
      break;
    }
    case "salaryCapCost": {
      const ca = a.salary_cap_cost ?? -1;
      const cb = b.salary_cap_cost ?? -1;
      out = ca - cb;
      break;
    }
    case "rsPoints":
      out = pa.rsPoints - pb.rsPoints;
      break;
    case "plePoints":
      out = pa.plePoints - pb.plePoints;
      break;
    case "beltPoints":
      out = pa.beltPoints - pb.beltPoints;
      break;
    case "totalPoints":
      out = pa.totalPoints - pb.totalPoints;
      break;
    case "ppm": {
      const ppmA = ma.mw > 0 ? (pa.rsPoints + pa.plePoints) / ma.mw : 0;
      const ppmB = mb.mw > 0 ? (pb.rsPoints + pb.plePoints) / mb.mw : 0;
      out = ppmA - ppmB;
      break;
    }
    case "mw":
      out = ma.mw - mb.mw;
      break;
    case "win":
      out = ma.win - mb.win;
      break;
    case "winPct": {
      const wa = ma.mw > 0 ? (ma.win / ma.mw) * 100 : 0;
      const wb = mb.mw > 0 ? (mb.win / mb.mw) * 100 : 0;
      out = wa - wb;
      break;
    }
    case "loss":
      out = ma.loss - mb.loss;
      break;
    case "lossPct": {
      const la = ma.mw > 0 ? (ma.loss / ma.mw) * 100 : 0;
      const lb = mb.mw > 0 ? (mb.loss / mb.mw) * 100 : 0;
      out = la - lb;
      break;
    }
    case "nc":
      out = ma.nc - mb.nc;
      break;
    case "dqw":
      out = ma.dqw - mb.dqw;
      break;
    case "dql":
      out = ma.dql - mb.dql;
      break;
    case "dqPct": {
      const dqa = ma.mw > 0 ? ((ma.dqw + ma.dql) / ma.mw) * 100 : 0;
      const dqb = mb.mw > 0 ? ((mb.dqw + mb.dql) / mb.mw) * 100 : 0;
      out = dqa - dqb;
      break;
    }
    case "rosteredPct": {
      const ra = a.rosteredPercent ?? -1;
      const rb = b.rosteredPercent ?? -1;
      out = ra - rb;
      break;
    }
  }
  return dir === "asc" ? out : -out;
}

const HEADER_CONFIG: { key: SortColumn | null; label: string; minW: number; align: "left" | "center"; section?: string }[] = [
  { key: "roster", label: "Roster", minW: 56, align: "center", section: "PLAYER" },
  { key: "rank", label: "Rank", minW: 48, align: "center", section: "PLAYER" },
  { key: null, label: "", minW: 76, align: "center", section: "PLAYER" },
  { key: "name", label: "Name", minW: 220, align: "left", section: "PLAYER" },
  { key: null, label: "Titles", minW: 64, align: "center", section: "PLAYER" },
  { key: null, label: "Faction", minW: 96, align: "center", section: "STATUS" },
  { key: "gender", label: "Gender", minW: 68, align: "center", section: "INFO" },
  { key: "age", label: "Age", minW: 52, align: "center", section: "INFO" },
  { key: "salaryCapCost", label: "Value", minW: 56, align: "center", section: "INFO" },
  { key: "rosteredPct", label: "% Ros.", minW: 72, align: "center", section: "INFO" },
  { key: "rsPoints", label: "R/S", minW: 72, align: "center", section: "POINTS" },
  { key: "plePoints", label: "PLE", minW: 72, align: "center", section: "POINTS" },
  { key: "beltPoints", label: "Belt", minW: 72, align: "center", section: "POINTS" },
  { key: "totalPoints", label: "TOT", minW: 80, align: "center", section: "POINTS" },
  { key: "ppm", label: "PPM", minW: 56, align: "center", section: "POINTS" },
  { key: "mw", label: "MW", minW: 56, align: "center", section: "MATCHES" },
  { key: "win", label: "Win", minW: 56, align: "center", section: "MATCHES" },
  { key: "winPct", label: "W%", minW: 52, align: "center", section: "MATCHES" },
  { key: "loss", label: "Loss", minW: 56, align: "center", section: "MATCHES" },
  { key: "lossPct", label: "L%", minW: 52, align: "center", section: "MATCHES" },
  { key: "nc", label: "NC", minW: 56, align: "center", section: "MATCHES" },
  { key: "dqw", label: "DQW", minW: 56, align: "center", section: "MATCHES" },
  { key: "dql", label: "DQL", minW: 56, align: "center", section: "MATCHES" },
  { key: "dqPct", label: "DQ%", minW: 52, align: "center", section: "MATCHES" },
];

const STICKY_COLUMN_COUNT = 6; // Default sticky columns before scroll area
type StickyColDef = {
  id: string;
  label: string;
  minW: number;
  sortKey: SortColumn | null;
  align: "left" | "center";
};

const DEFAULT_STICKY_COLUMNS: StickyColDef[] = [
  { id: "roster", label: "Roster", minW: 56, sortKey: "roster", align: "center" },
  { id: "rank", label: "Rank", minW: 48, sortKey: "rank", align: "center" },
  { id: "image", label: "", minW: 76, sortKey: null, align: "center" },
  { id: "name", label: "Name", minW: 220, sortKey: "name", align: "left" },
  { id: "titles", label: "Titles", minW: 64, sortKey: null, align: "center" },
  { id: "faction", label: "Faction", minW: 96, sortKey: null, align: "center" },
];

const SALARY_CAP_STICKY_COLUMNS: StickyColDef[] = [
  { id: "roster", label: "Roster", minW: 56, sortKey: "roster", align: "center" },
  { id: "rank", label: "Rank", minW: 48, sortKey: "rank", align: "center" },
  { id: "addDrop", label: "Add/Drop", minW: 72, sortKey: null, align: "center" },
  { id: "image", label: "", minW: 76, sortKey: null, align: "center" },
  { id: "name", label: "Name", minW: 220, sortKey: "name", align: "left" },
  { id: "titles", label: "Titles", minW: 64, sortKey: null, align: "center" },
  { id: "value", label: "Value", minW: 56, sortKey: "salaryCapCost", align: "center" },
];

function getStickyColumns(showSalaryCapCost: boolean, hideFactionColumn = false): StickyColDef[] {
  if (showSalaryCapCost) return SALARY_CAP_STICKY_COLUMNS;
  if (hideFactionColumn) return DEFAULT_STICKY_COLUMNS.filter((col) => col.id !== "faction");
  return DEFAULT_STICKY_COLUMNS;
}

function stickyGridTemplate(cols: StickyColDef[]): string {
  return cols.map((c) => `${c.minW}px`).join(" ");
}

function scrollHeadersForTable(showSalaryCapCost: boolean, showRosteredPercent: boolean) {
  const all = HEADER_CONFIG.slice(STICKY_COLUMN_COUNT);
  return all.filter((h) => {
    if (h.key === "salaryCapCost") return false;
    if (h.key === "rosteredPct" && !showRosteredPercent) return false;
    return true;
  });
}

function formatRosteredPercent(pct: number | null | undefined): string {
  if (pct == null || !Number.isFinite(pct)) return "—";
  const rounded = Math.round(pct * 10) / 10;
  return `${rounded.toFixed(1).replace(/\.0$/, "")}%`;
}

function rosteredPercentTitle(count: number | null | undefined, total: number | null | undefined): string {
  if (count == null || total == null) return "% Rostered";
  const teams = total === 1 ? "team" : "teams";
  return `${count} of ${total} ${teams} in active leagues`;
}
/** Minimum body row height; rows grow when long names / persona footnotes need more space. */
const BODY_ROW_HEIGHT = 80;
/** Fixed header row heights so left and right table headers match and body rows align. */
const HEADER_ROW_HEIGHT = 40;

const ROW_BG_ALT = "#f8f9fa";
const ROW_BG_MAIN = "#ffffff";

/** Medical plus (injury badge) — equal horizontal and vertical bars, not a Latin cross. */
function InjuryBadge({ size = 20, className }: { size?: number; className?: string }) {
  return (
    <span
      className={className}
      role="img"
      aria-label="Injured"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: "50%",
        background: "#fff",
        flexShrink: 0,
      }}
    >
      <svg width={size * 0.5} height={size * 0.5} viewBox="0 0 12 12" fill="none" stroke="#c00" strokeWidth="1.8" strokeLinecap="butt" aria-hidden>
        <path d="M6 2v8M2 6h8" />
      </svg>
    </span>
  );
}

const BORDER_TABLE = "#e0e0e0";
const HEADER_BG = "#f0f2f5";
/** Bolder border around Points and Matches sections. */
const SECTION_BORDER = "2px solid #999";

const thBase = {
  padding: "10px 12px",
  borderBottom: "2px solid " + BORDER_TABLE,
  borderRight: "1px solid " + BORDER_TABLE,
  color: "#1a1a1a",
  background: HEADER_BG,
  fontWeight: 600,
  fontSize: "13px",
} as const;

/** When on My Faction roster, highlight the TOT column. */
const TOT_HIGHLIGHT_STYLE: React.CSSProperties = { background: "#1a1a1a", color: "#fff", fontWeight: 700 };

const ALL_ROSTER_VALUES = ROSTER_CATEGORIES.map((c) => c.value);

/** Sort controls for Boxscore-style grid (subset of table columns). */
const BOXSORT_OPTIONS: { value: SortColumn; label: string }[] = [
  { value: "name", label: "Name" },
  { value: "roster", label: "Roster / brand" },
  { value: "rank", label: "Rank (fantasy points)" },
  { value: "totalPoints", label: "Total points" },
];

/** When provided, Status column shows owner name + propose-trade for rostered wrestlers. */
export type RosterOwnerInfo = { ownerName: string; ownerUserId: string };

type WrestlerListProps = {
  wrestlers: WrestlerRow[];
  /** Default sort column (e.g. "totalPoints" for League Leaders view). */
  defaultSortColumn?: SortColumn;
  /** Default sort direction. */
  defaultSortDir?: SortDir;
  /** Default points period when the period filter is shown (e.g. "allTime" for League Leaders / Free Agents). */
  defaultPointsPeriod?: PointsPeriod;
  /** League slug for "propose trade" links (e.g. League Leaders in a league context). */
  leagueSlug?: string | null;
  /** When set, profile links include from= so back nav returns here. */
  wrestlerProfileFrom?:
    | "league-leaders"
    | "free-agents"
    | "team"
    | "statistics"
    | null;
  /** Wrestler id -> owner info. When set, Status shows owner name + propose trade for rostered; else FA + add/flag. */
  rosterByWrestler?: Record<string, RosterOwnerInfo> | null;
  /** When true, hide the Include (roster/brand) filter row. Used e.g. on My Faction roster where the list is already just that roster. */
  hideRosterFilter?: boolean;
  /**
   * `boxscore` — roster grid on light page shell; dark inset cards link to Draftastic profiles.
   * `default` — full sortable stats table (league pages, etc.).
   */
  variant?: "default" | "boxscore";
  /** Shows a simple table/cards toggle above non-boxscore wrestler views. */
  enableViewToggle?: boolean;
  /** Show * footnote legend for Road to SummerSlam NXT-brand scoring scope. */
  rtsNxtPointsFootnote?: boolean;
  /** When false, hide * markers for NXT-included points/stats (leagues where NXT counts fully). */
  showNxtPointMarkers?: boolean;
  /** When true, Include filter defaults to Raw + SmackDown + NXT (also implied by showSalaryCapCost). */
  includeNxtInDefaultRosterFilter?: boolean;
  /** Show salary cap Value column (salary cap leagues). */
  showSalaryCapCost?: boolean;
  /** League Leaders: % of teams in active public and private leagues that roster each wrestler. */
  showRosteredPercent?: boolean;
  /** Denominator for the % Ros. tooltip. */
  rosteredTeamTotal?: number | null;
  /** My roster + cap context for salary cap Add/Drop column (logged-in member only). */
  salaryCapRosterActions?: SalaryCapRosterActionsConfig | null;
  /** Public stats tables: hide league faction ownership and add/watch actions. */
  hideFactionColumn?: boolean;
  /** Public stats tables: omit the league-only "Since League Start" period. */
  hideSinceLeagueStartPeriod?: boolean;
  /** Public mobile: comprehensive scrollable stats table, with matches and W-L-D on cards. */
  showMobileMatchRecord?: boolean;
};

function wrestlerProfileHref(
  wrestlerId: string,
  leagueSlug?: string | null,
  from?:
    | "league-leaders"
    | "free-agents"
    | "team"
    | "statistics"
    | null
): string {
  const base = `/wrestlers/${encodeURIComponent(wrestlerId)}`;
  const params = new URLSearchParams();
  if (leagueSlug) params.set("league", leagueSlug);
  if (from) params.set("from", from);
  const q = params.toString();
  return q ? `${base}?${q}` : base;
}

function SalaryCapValueFilter({
  allSelected,
  included,
  onToggle,
  onSelectAll,
}: {
  allSelected: boolean;
  included: ReadonlySet<number>;
  onToggle: (value: number) => void;
  onSelectAll: () => void;
}) {
  return (
    <div className="wrestler-list-value-filters" role="group" aria-label="Filter by salary cap value">
      <button
        type="button"
        className="wrestler-list-value-chip"
        aria-pressed={allSelected}
        onClick={onSelectAll}
      >
        All
      </button>
      {SALARY_CAP_VALUE_TIERS.map((value) => (
        <button
          key={value}
          type="button"
          className="wrestler-list-value-chip"
          aria-pressed={!allSelected && included.has(value)}
          onClick={() => onToggle(value)}
        >
          ${value}
        </button>
      ))}
    </div>
  );
}

function CardStat({
  label,
  value,
  title,
  tone,
}: {
  label: string;
  value: ReactNode;
  title?: string;
  tone?: "rating" | "value";
}) {
  return (
    <span className={tone ? `wrestler-card-stat wrestler-card-stat--${tone}` : "wrestler-card-stat"} title={title}>
      <span className="wrestler-card-stat-label">{label}</span>
      <span className="wrestler-card-stat-value">{value}</span>
    </span>
  );
}

function PointsPeriodMenu({
  value,
  options,
  onChange,
  compact = false,
}: {
  value: PointsPeriod;
  options: { value: string; label: string }[];
  onChange: (value: PointsPeriod) => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<{ top: number; left: number; width: number; maxHeight: number } | null>(null);
  const current = options.find((option) => option.value === value) ?? options[0];

  const place = () => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const width = Math.max(rect.width, 168);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8));
    const spaceBelow = window.innerHeight - rect.bottom - 8;
    const spaceAbove = rect.top - 8;
    const openUp = spaceBelow < 180 && spaceAbove > spaceBelow;
    const maxHeight = Math.max(120, Math.min(280, openUp ? spaceAbove : spaceBelow));
    const top = openUp ? Math.max(8, rect.top - 4 - maxHeight) : rect.bottom + 4;
    setBox({ top, left, width, maxHeight });
  };

  useEffect(() => {
    if (!open) return;
    place();
    const close = () => setOpen(false);
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", place);
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", place);
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={compact ? "wrestler-list-period-btn wrestler-list-period-btn--compact" : "wrestler-list-period-btn"}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label="Points period"
        onClick={() => setOpen((was) => !was)}
      >
        <span>{current?.label ?? "Period"}</span>
        <span aria-hidden>▾</span>
      </button>
      {open && box
        ? createPortal(
            <div
              ref={menuRef}
              role="listbox"
              aria-label="Points period"
              className="wrestler-list-period-menu"
              style={{ top: box.top, left: box.left, width: box.width, maxHeight: box.maxHeight }}
            >
              {options.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={option.value === value}
                  className="wrestler-list-period-option"
                  onClick={() => {
                    onChange(option.value as PointsPeriod);
                    setOpen(false);
                  }}
                >
                  {option.label}
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  );
}

function SortableColumnHeader({
  label,
  column,
  sortColumn,
  sortDir,
  onSort,
  align,
  highlightTOT,
  compact = false,
}: {
  label: string;
  column: SortColumn;
  sortColumn: SortColumn;
  sortDir: SortDir;
  onSort: (c: SortColumn) => void;
  align: "left" | "center";
  highlightTOT?: boolean;
  compact?: boolean;
}) {
  const isActive = sortColumn === column;
  return (
    <button
      type="button"
      className="wrestler-list-sort-btn"
      onClick={() => onSort(column)}
      title={`Sort by ${label}`}
      aria-label={
        isActive
          ? `${label}, sorted ${sortDir === "asc" ? "ascending" : "descending"}. Click to reverse order.`
          : `Sort table by ${label}`
      }
      aria-pressed={isActive}
      style={{
        width: "100%",
        padding: compact ? "1px 0" : "2px 4px",
        margin: compact ? 0 : -2,
        border: "none",
        background: "none",
        color: highlightTOT ? "#fff" : isActive ? "var(--color-blue)" : "inherit",
        font: "inherit",
        cursor: "pointer",
        display: "flex",
        alignItems: "center",
        justifyContent: align === "center" ? "center" : "flex-start",
        gap: compact ? 1 : 4,
        whiteSpace: "nowrap",
      }}
    >
      <span>{label}</span>
      <span
        aria-hidden
        className="wrestler-list-sort-glyph"
        data-active={isActive ? "true" : "false"}
        data-on-dark={highlightTOT ? "true" : "false"}
      >
        {isActive ? (sortDir === "asc" ? "↑" : "↓") : "↕"}
      </span>
    </button>
  );
}

export default function WrestlerList({
  wrestlers,
  defaultSortColumn = "roster",
  defaultSortDir = "asc",
  defaultPointsPeriod,
  leagueSlug,
  wrestlerProfileFrom,
  rosterByWrestler,
  hideRosterFilter = false,
  variant = "default",
  enableViewToggle = false,
  rtsNxtPointsFootnote = false,
  showNxtPointMarkers = true,
  includeNxtInDefaultRosterFilter = false,
  showSalaryCapCost = false,
  showRosteredPercent = false,
  rosteredTeamTotal = null,
  salaryCapRosterActions = null,
  hideFactionColumn = false,
  hideSinceLeagueStartPeriod = false,
  showMobileMatchRecord = false,
}: WrestlerListProps) {
  const includeNxtByDefault = includeNxtInDefaultRosterFilter || showSalaryCapCost;
  const isBoxscore = variant === "boxscore";
  const stickyColumns = useMemo(
    () => getStickyColumns(showSalaryCapCost, hideFactionColumn),
    [showSalaryCapCost, hideFactionColumn]
  );
  const stickyGridCols = useMemo(() => stickyGridTemplate(stickyColumns), [stickyColumns]);
  const stickyTotalWidth = useMemo(
    () => stickyColumns.reduce((sum, c) => sum + c.minW, 0),
    [stickyColumns]
  );
  const myRosterIdSet = useMemo(
    () => new Set(salaryCapRosterActions?.myRosterIds ?? []),
    [salaryCapRosterActions]
  );
  const tradeLockedSet = useMemo(
    () =>
      new Set(
        (salaryCapRosterActions?.tradeLockedWrestlerIds ?? [])
          .map((id) => String(id).trim())
          .filter(Boolean)
      ),
    [salaryCapRosterActions]
  );
  const scrollHeaders = useMemo(
    () => scrollHeadersForTable(showSalaryCapCost, showRosteredPercent),
    [showSalaryCapCost, showRosteredPercent]
  );
  const showLeagueStatusColumn = !hideFactionColumn && !showSalaryCapCost;
  const mobileStatsScrollGrid = useMemo(
    () =>
      mobileStatsScrollGridTemplate({
        showRosteredPercent,
        showSalaryCapCost,
        showLeagueStatus: showLeagueStatusColumn,
      }),
    [showRosteredPercent, showSalaryCapCost, showLeagueStatusColumn]
  );
  const scrollTotalWidth = useMemo(() => scrollHeaders.reduce((s, h) => s + h.minW, 0), [scrollHeaders]);
  const infoColCount = useMemo(() => scrollHeaders.filter((h) => h.section === "INFO").length, [scrollHeaders]);
  const pointsColCount = useMemo(() => scrollHeaders.filter((h) => h.section === "POINTS").length, [scrollHeaders]);
  const pointsStartCol = 1 + infoColCount;
  const matchesStartCol = pointsStartCol + pointsColCount;
  const [sortColumn, setSortColumn] = useState<SortColumn>(defaultSortColumn);
  const [sortDir, setSortDir] = useState<SortDir>(defaultSortDir);
  const [search, setSearch] = useState("");
  const [includedRosters, setIncludedRosters] = useState<Set<string>>(
    () =>
      hideRosterFilter
        ? new Set(ALL_ROSTER_VALUES)
        : new Set(includeNxtByDefault ? ["Raw", "SmackDown", "NXT"] : ["Raw", "SmackDown"])
  );
  const [includeMale, setIncludeMale] = useState(true);
  const [includeFemale, setIncludeFemale] = useState(true);
  const [includedValues, setIncludedValues] = useState<Set<number>>(allSalaryCapValues);
  const [pointsPeriod, setPointsPeriod] = useState<PointsPeriod>(
    defaultPointsPeriod ?? "sinceStart"
  );
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [isMobileFiltersUi, setIsMobileFiltersUi] = useState(false);
  const [mobileViewport, setMobileViewport] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  const [displayMode, setDisplayMode] = useState<"table" | "cards">(showMobileMatchRecord ? "table" : "cards");

  useEffect(() => {
    const apply = () => setIsMobileFiltersUi(window.innerWidth <= 900);
    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, []);

  useEffect(() => {
    if (!mobileFiltersOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileFiltersOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", onKey);
    };
  }, [mobileFiltersOpen]);

  useEffect(() => {
    if (!mobileFiltersOpen) {
      setMobileViewport(null);
      return;
    }
    const updateViewport = () => {
      const vv = window.visualViewport;
      if (vv) {
        setMobileViewport({
          left: vv.offsetLeft,
          top: vv.offsetTop,
          width: vv.width,
          height: vv.height,
        });
        return;
      }
      setMobileViewport({
        left: 0,
        top: 0,
        width: window.innerWidth,
        height: window.innerHeight,
      });
    };
    updateViewport();
    window.addEventListener("resize", updateViewport);
    window.addEventListener("scroll", updateViewport, true);
    window.visualViewport?.addEventListener("resize", updateViewport);
    window.visualViewport?.addEventListener("scroll", updateViewport);
    return () => {
      window.removeEventListener("resize", updateViewport);
      window.removeEventListener("scroll", updateViewport, true);
      window.visualViewport?.removeEventListener("resize", updateViewport);
      window.visualViewport?.removeEventListener("scroll", updateViewport);
    };
  }, [mobileFiltersOpen]);

  useEffect(() => {
    if (!isBoxscore) return;
    if (!BOXSORT_OPTIONS.some((o) => o.value === sortColumn)) {
      setSortColumn("name");
      setSortDir("asc");
    }
  }, [isBoxscore, sortColumn]);

  const mobileViewToggleEnabled = enableViewToggle && isMobileFiltersUi;
  const showCards =
    !isBoxscore && (mobileViewToggleEnabled ? displayMode === "cards" : isMobileFiltersUi);
  const showTable =
    !isBoxscore && (mobileViewToggleEnabled ? displayMode === "table" : !isMobileFiltersUi);

  const hasPointsPeriodFilter =
    wrestlers.length > 0 &&
    ("totalPoints2025" in wrestlers[0] || "totalPointsAllTime" in wrestlers[0]);

  const handleSort = (col: SortColumn) => {
    if (col === sortColumn) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortColumn(col);
      setSortDir("asc");
    }
  };

  const toggleRoster = (value: string) => {
    setIncludedRosters((prev) => {
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      return next;
    });
  };

  const selectAllRosters = () => setIncludedRosters(new Set(ALL_ROSTER_VALUES));
  const clearAllRosters = () => setIncludedRosters(new Set());
  const selectAllGenders = () => {
    setIncludeMale(true);
    setIncludeFemale(true);
  };
  const clearAllGenders = () => {
    setIncludeMale(false);
    setIncludeFemale(false);
  };
  const selectAllValues = () => setIncludedValues(allSalaryCapValues());
  const allValuesSelected = SALARY_CAP_VALUE_TIERS.every((value) => includedValues.has(value));
  const toggleValue = (value: number) => {
    setIncludedValues((prev) => {
      const everyTier = SALARY_CAP_VALUE_TIERS.every((tier) => prev.has(tier));
      if (everyTier) return new Set([value]);
      const next = new Set(prev);
      if (next.has(value)) next.delete(value);
      else next.add(value);
      if (next.size === 0) return allSalaryCapValues();
      return next;
    });
  };

  const filteredAndSorted = useMemo(() => {
    let list = wrestlers.filter((w) => includedRosters.has(wrestlerRosterFromBrand(w.brand)));
    list = list.filter((w) => passesGenderFilter(w, includeMale, includeFemale));
    if (showSalaryCapCost) {
      list = list.filter((w) => passesSalaryValueFilter(w.salary_cap_cost, includedValues));
    }
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (w) =>
          (w.name ?? "").toLowerCase().includes(q) ||
          (w.id ?? "").toLowerCase().includes(q)
      );
    }
    list.sort((a, b) => {
      const cmp = compare(a, b, sortColumn, sortDir, pointsPeriod);
      return cmp !== 0 ? cmp : byName(a, b);
    });
    return list;
  }, [wrestlers, sortColumn, sortDir, search, includedRosters, includeMale, includeFemale, pointsPeriod, showSalaryCapCost, includedValues]);

  /** Rank by total points (selected period) among filtered wrestlers; 1 = highest. */
  const rankByWrestlerId = useMemo(() => {
    let list = wrestlers.filter((w) => includedRosters.has(wrestlerRosterFromBrand(w.brand)));
    list = list.filter((w) => passesGenderFilter(w, includeMale, includeFemale));
    if (showSalaryCapCost) {
      list = list.filter((w) => passesSalaryValueFilter(w.salary_cap_cost, includedValues));
    }
    const q = search.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (w) =>
          (w.name ?? "").toLowerCase().includes(q) ||
          (w.id ?? "").toLowerCase().includes(q)
      );
    }
    const sorted = [...list].sort(
      (a, b) => compare(a, b, "totalPoints", "desc", pointsPeriod) || byName(a, b)
    );
    const map = new Map<string, number>();
    sorted.forEach((w, i) => map.set(w.id, i + 1));
    return map;
  }, [wrestlers, includedRosters, includeMale, includeFemale, search, pointsPeriod, showSalaryCapCost, includedValues]);

  const flatList = filteredAndSorted;
  const totalCount = wrestlers.length;
  const viewportLeft = mobileViewport?.left ?? 0;
  const viewportTop = mobileViewport?.top ?? 0;
  const viewportWidth = mobileViewport?.width ?? 390;
  const viewportHeight = mobileViewport?.height ?? 844;
  const mobileInputStyle: React.CSSProperties = {
    width: "100%",
    border: "1px solid var(--color-border)",
    borderRadius: 8,
    padding: "8px 10px",
    fontSize: 13,
    boxSizing: "border-box",
    minWidth: 0,
  };

  const mobileFiltersPortal =
    isMobileFiltersUi && mobileFiltersOpen && typeof document !== "undefined"
      ? createPortal(
          <div
            role="presentation"
            onClick={() => setMobileFiltersOpen(false)}
            style={{
              position: "fixed",
              top: viewportTop,
              left: viewportLeft,
              width: viewportWidth,
              height: viewportHeight,
              margin: 0,
              padding: 0,
              zIndex: 2000,
              overflow: "hidden",
              background: "rgba(0,0,0,0.56)",
            }}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Filters"
              onClick={(e) => e.stopPropagation()}
              style={{
                position: "fixed",
                top: viewportTop,
                left: viewportLeft,
                width: viewportWidth,
                height: viewportHeight,
                margin: 0,
                padding: 0,
                background: "var(--color-bg-card)",
                display: "flex",
                flexDirection: "column",
                overflow: "hidden",
                boxSizing: "border-box",
              }}
            >
              <div
                style={{
                  flex: "1 1 auto",
                  minHeight: 0,
                  overflowX: "hidden",
                  overflowY: "auto",
                  padding: "10px",
                  boxSizing: "border-box",
                }}
              >
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                  <h2 style={{ margin: 0, fontSize: 32/32 + "rem" }}>Filters</h2>
                  <button type="button" onClick={() => setMobileFiltersOpen(false)} style={{ border: "1px solid var(--color-border)", borderRadius: 999, width: 30, height: 30, background: "transparent" }}>✕</button>
                </div>

                {!hideRosterFilter && (
                  <div style={{ marginBottom: 10 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: "var(--color-text-muted)", marginBottom: 6 }}>Include:</div>
                    <div style={{ display: "grid", gap: 6 }}>
                      {ROSTER_CATEGORIES.map(({ value, label }) => (
                        <label key={value} style={{ ...mobileInputStyle, display: "flex", alignItems: "center", gap: 8, minHeight: 36 }}>
                          <input type="checkbox" checked={includedRosters.has(value)} onChange={() => toggleRoster(value)} />
                          <span style={{ fontSize: 12 }}>{label}</span>
                        </label>
                      ))}
                    </div>
                    <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                      <button type="button" className="wrestler-list-reset" style={mobileInputStyle} onClick={selectAllRosters}>All</button>
                      <button type="button" className="wrestler-list-reset" style={mobileInputStyle} onClick={clearAllRosters}>None</button>
                    </div>
                  </div>
                )}

                <div style={{ marginBottom: 10 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "var(--color-text-muted)", marginBottom: 6 }}>Gender:</div>
                  <div style={{ display: "grid", gap: 6 }}>
                    <label style={{ ...mobileInputStyle, display: "flex", alignItems: "center", gap: 8, minHeight: 36 }}>
                      <input type="checkbox" checked={includeMale} onChange={() => setIncludeMale((v) => !v)} />
                      <span style={{ fontSize: 12 }}>Male</span>
                    </label>
                    <label style={{ ...mobileInputStyle, display: "flex", alignItems: "center", gap: 8, minHeight: 36 }}>
                      <input type="checkbox" checked={includeFemale} onChange={() => setIncludeFemale((v) => !v)} />
                      <span style={{ fontSize: 12 }}>Female</span>
                    </label>
                  </div>
                  <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
                    <button type="button" className="wrestler-list-reset" style={mobileInputStyle} onClick={selectAllGenders}>All</button>
                    <button type="button" className="wrestler-list-reset" style={mobileInputStyle} onClick={clearAllGenders}>None</button>
                  </div>
                </div>

                <button
                  type="button"
                  className="wrestler-list-reset"
                  style={mobileInputStyle}
                  onClick={() => {
                    setSearch("");
                    selectAllRosters();
                    selectAllGenders();
                    selectAllValues();
                  }}
                >
                  Reset filters
                </button>
              </div>

              <div
                style={{
                  flex: "0 0 auto",
                  position: "sticky",
                  bottom: 0,
                  padding: "8px 10px calc(8px + env(safe-area-inset-bottom, 0px))",
                  borderTop: "1px solid var(--color-border)",
                  background: "var(--color-bg-elevated)",
                  boxSizing: "border-box",
                }}
              >
                <button type="button" className="wrestler-list-mobile-filters-close" style={{ width: "100%", padding: "10px 12px", border: "none", borderRadius: 8, background: "var(--color-blue)", color: "#fff", fontSize: 14, fontWeight: 700 }} onClick={() => setMobileFiltersOpen(false)}>
                  Apply filters
                </button>
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  const listContent = (
    <>
      {isMobileFiltersUi && !isBoxscore && (
        <div style={{ marginBottom: 12 }}>
          <button
            type="button"
            onClick={() => setMobileFiltersOpen(true)}
            style={{ width: "100%", padding: "10px 14px", border: "1px solid var(--color-border)", borderRadius: 8, background: "var(--color-bg-input)", fontWeight: 700 }}
          >
            Filters
          </button>
          <div style={{ marginTop: 10 }}>
            <label
              htmlFor="wrestler-search-mobile-outside"
              style={{ display: "block", fontSize: 12, fontWeight: 700, color: "var(--color-text-muted)", marginBottom: 6 }}
            >
              Search wrestler
            </label>
            <input
              id="wrestler-search-mobile-outside"
              type="search"
              placeholder="Wrestler name"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={mobileInputStyle}
            />
          </div>
          {showSalaryCapCost ? (
            <SalaryCapValueFilter
              allSelected={allValuesSelected}
              included={includedValues}
              onToggle={toggleValue}
              onSelectAll={selectAllValues}
            />
          ) : null}
        </div>
      )}
      {/* Toolbar: Roster checkboxes (optional), Period, Search, Reset */}
      <div className={`wrestler-list-toolbar${isBoxscore ? " wrestler-list-toolbar--boxscore" : ""}`} style={isMobileFiltersUi && !isBoxscore ? { display: "none" } : undefined}>
        {!hideRosterFilter && (
          <div className="wrestler-list-roster-filters">
            <span className="wrestler-list-roster-label">Include:</span>
            <div className="wrestler-list-roster-checkboxes" role="group" aria-label="Filter by roster">
              {ROSTER_CATEGORIES.map(({ value, label }) => (
                <label key={value} className="wrestler-list-roster-check">
                  <input
                    type="checkbox"
                    checked={includedRosters.has(value)}
                    onChange={() => toggleRoster(value)}
                    aria-label={`Include ${label}`}
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
            <div className="wrestler-list-roster-actions">
              <button type="button" className="wrestler-list-reset" onClick={selectAllRosters}>
                All
              </button>
              <button type="button" className="wrestler-list-reset" onClick={clearAllRosters}>
                None
              </button>
            </div>
          </div>
        )}
        <div className="wrestler-list-roster-filters wrestler-list-gender-filters">
          <span className="wrestler-list-roster-label">Gender:</span>
          <div className="wrestler-list-roster-checkboxes" role="group" aria-label="Filter by gender">
            <label className="wrestler-list-roster-check">
              <input
                type="checkbox"
                checked={includeMale}
                onChange={() => setIncludeMale((v) => !v)}
                aria-label="Include male wrestlers"
              />
              <span>Male</span>
            </label>
            <label className="wrestler-list-roster-check">
              <input
                type="checkbox"
                checked={includeFemale}
                onChange={() => setIncludeFemale((v) => !v)}
                aria-label="Include female wrestlers"
              />
              <span>Female</span>
            </label>
          </div>
          <div className="wrestler-list-roster-actions">
            <button type="button" className="wrestler-list-reset" onClick={selectAllGenders}>
              All
            </button>
            <button type="button" className="wrestler-list-reset" onClick={clearAllGenders}>
              None
            </button>
          </div>
        </div>
        {showSalaryCapCost ? (
          <SalaryCapValueFilter
            allSelected={allValuesSelected}
            included={includedValues}
            onToggle={toggleValue}
            onSelectAll={selectAllValues}
          />
        ) : null}
        {hasPointsPeriodFilter && (
          <div className="wrestler-list-filter-row">
            <label>Period</label>
            <PointsPeriodMenu
              value={pointsPeriod}
              options={pointsPeriodMenuOptions("desktop", Date.now(), {
                includeSinceLeagueStart: !hideSinceLeagueStartPeriod,
              })}
              onChange={setPointsPeriod}
            />
          </div>
        )}
        <div className="wrestler-list-filter-row">
          <label htmlFor="wrestler-search">Search</label>
          <div className="wrestler-list-search-wrap">
            <span className="wrestler-list-search-icon" aria-hidden>⌕</span>
            <input
              id="wrestler-search"
              type="search"
              placeholder="Wrestler name"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search wrestlers by name"
            />
          </div>
        </div>
        <button
          type="button"
          className="wrestler-list-reset"
          onClick={() => {
            setSearch("");
            selectAllRosters();
            selectAllGenders();
            selectAllValues();
          }}
        >
          Reset filters
        </button>
      </div>
      {mobileFiltersPortal}

      {isBoxscore && (
        <div className="wrestlers-boxscore-sort-row" role="group" aria-label="Sort roster">
          <label htmlFor="wrestlers-boxscore-sort-col" className="wrestlers-boxscore-sort-label">
            Sort by
          </label>
          <select
            id="wrestlers-boxscore-sort-col"
            className="wrestlers-boxscore-sort-select"
            value={sortColumn}
            onChange={(e) => {
              const col = e.target.value as SortColumn;
              setSortColumn(col);
              setSortDir(col === "name" || col === "roster" ? "asc" : "desc");
            }}
          >
            {BOXSORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <label htmlFor="wrestlers-boxscore-sort-dir" className="wrestlers-boxscore-sort-label">
            Order
          </label>
          <select
            id="wrestlers-boxscore-sort-dir"
            className="wrestlers-boxscore-sort-select"
            value={sortDir}
            onChange={(e) => setSortDir(e.target.value as SortDir)}
          >
            <option value="asc">Ascending</option>
            <option value="desc">Descending</option>
          </select>
        </div>
      )}

      {!isBoxscore && (
        <>
          {mobileViewToggleEnabled && (
            <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
              <div
                role="group"
                aria-label="Wrestlers view mode"
                style={{
                  display: "inline-flex",
                  border: "1px solid var(--color-border)",
                  borderRadius: 8,
                  overflow: "hidden",
                }}
              >
                <button
                  type="button"
                  onClick={() => setDisplayMode("table")}
                  style={{
                    border: "none",
                    padding: "8px 12px",
                    fontSize: 12,
                    fontWeight: 700,
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                    cursor: "pointer",
                    background: displayMode === "table" ? "#111" : "var(--color-bg-surface)",
                    color: displayMode === "table" ? "#fff" : "var(--color-text)",
                  }}
                  aria-pressed={displayMode === "table"}
                >
                  List View
                </button>
                <button
                  type="button"
                  onClick={() => setDisplayMode("cards")}
                  style={{
                    border: "none",
                    borderLeft: "1px solid var(--color-border)",
                    padding: "8px 12px",
                    fontSize: 12,
                    fontWeight: 700,
                    letterSpacing: "0.04em",
                    textTransform: "uppercase",
                    cursor: "pointer",
                    background: displayMode === "cards" ? "#111" : "var(--color-bg-surface)",
                    color: displayMode === "cards" ? "#fff" : "var(--color-text)",
                  }}
                  aria-pressed={displayMode === "cards"}
                >
                  Card View
                </button>
              </div>
              {hasPointsPeriodFilter && (
                <PointsPeriodMenu
                  value={pointsPeriod}
                  options={pointsPeriodMenuOptions("mobile")}
                  onChange={setPointsPeriod}
                  compact
                />
              )}
            </div>
          )}
        <p className="wrestler-list-sort-hint" role="note">
          Column headings with a ↕ control sort the table. Click once to sort, again to reverse. (Image and Titles columns are not sortable.)
        </p>
        </>
      )}

      {!isBoxscore && (
        <>
      {/* Mobile: card list (no truncated headers or rotated text) */}
      <div className="wrestler-list-cards" style={{ display: showCards ? "flex" : "none" }}>
        {flatList.length === 0 ? null : flatList.map((w) => {
          const roster = wrestlerRosterFromBrand(w.brand);
          const style = BRAND_STYLES[roster] ?? BRAND_STYLES.Other;
          const age = calculateAge(w.dob);
          const pts = getPointsForPeriod(w, pointsPeriod);
          const ms = getMatchStatsForPeriod(w, pointsPeriod);
          const canAddFromCard = Boolean(leagueSlug) && !rosterByWrestler?.[w.id];
          return (
            <article
              key={w.id}
              className="wrestler-card"
            >
            <Link
              href={wrestlerProfileHref(w.id, leagueSlug, wrestlerProfileFrom ?? undefined)}
              className="wrestler-card-link"
            >
              <div className="wrestler-card-identity">
              <div className="wrestler-card-brand">
              {showSalaryCapCost ? (
                <span className="wrestler-card-value" title="Salary cap value">
                  {w.salary_cap_cost != null ? `$${w.salary_cap_cost}` : "—"}
                </span>
              ) : null}
              <span
                className="wrestler-card-roster"
                style={{ background: style.showBg, color: "#fff" }}
              >
                {style.label}
              </span>
              </div>
              <div className="wrestler-card-img-wrap">
                <WrestlerHeadshotImage
                  src={w.image_url ?? null}
                  alt=""
                  width={52}
                  height={52}
                  sizes="52px"
                  className="wrestler-card-img"
                  style={{ width: 52, height: 52, borderRadius: "50%", objectFit: "cover" }}
                />
                {isInjured(w.status) && (
                  <span className="wrestler-card-injury-badge" title="Injured">
                    <InjuryBadge size={22} />
                  </span>
                )}
                <span className="wrestler-card-total-points">
                  {formatFantasyPoints(pts.totalPoints)}
                  <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                  <RtsNxtPointSuffix w={w} /> pts
                </span>
              </div>
              <div className="wrestler-card-body">
                <span className="wrestler-card-name" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                  {w.name || w.id}
                  {isInjured(w.status) && (
                    <span className="wrestler-card-inj" aria-label="Injured"> INJ</span>
                  )}
                </span>
                {w.currentChampionship && (
                  <span className="wrestler-card-meta" style={{ display: "block", marginTop: 2, fontWeight: 500, color: "#b8860b" }}>
                    {w.currentChampionship}
                  </span>
                )}
                <span className="wrestler-card-meta">
                  {rankByWrestlerId.get(w.id) != null && (
                    <>Rank {rankByWrestlerId.get(w.id)} · </>
                  )}
                  {normalizeGender(w.gender)} · {age != null ? age : "—"} yrs
                </span>
              </div>
              </div>
              <div className="wrestler-card-stats">
                <div className="wrestler-card-stats-row">
                  <CardStat label="Matches" value={ms.mw} title="Matches wrestled" />
                  <CardStat
                    label="Record"
                    value={`${ms.win}-${ms.loss}-${ms.nc}`}
                    title="Wins-Losses-Draws"
                  />
                  {showRosteredPercent ? (
                    <CardStat
                      label="% Ros."
                      value={formatRosteredPercent(w.rosteredPercent)}
                      title={rosteredPercentTitle(w.rosteredTeamCount, rosteredTeamTotal)}
                    />
                  ) : null}
                </div>
                <div className="wrestler-card-points">
                  <span className="wrestler-card-points-label">Points</span>
                <div className="wrestler-card-stats-row">
                  <CardStat
                    label="R/S"
                    value={
                      <>
                        {formatFantasyPoints(pts.rsPoints)}
                        <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                        <RtsNxtPointSuffix w={w} />
                      </>
                    }
                  />
                  <CardStat
                    label="PLE"
                    value={
                      <>
                        {formatFantasyPoints(pts.plePoints)}
                        <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                        <RtsNxtPointSuffix w={w} />
                      </>
                    }
                  />
                  <CardStat
                    label="Belt"
                    value={
                      <>
                        {formatFantasyPoints(pts.beltPoints)}
                        <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                        <RtsNxtPointSuffix w={w} />
                      </>
                    }
                  />
                </div>
                </div>
              </div>
            </Link>
            {canAddFromCard && leagueSlug ? (
              <WrestlerCardAddButton
                leagueSlug={leagueSlug}
                wrestlerId={w.id}
                wrestlerName={w.name}
                salaryCapCost={w.salary_cap_cost}
              />
            ) : null}
            </article>
          );
        })}
      </div>

      {mobileViewToggleEnabled && displayMode === "table" && showMobileMatchRecord && (
        <div className="public-stats-mobile-table-wrap">
          <p className="public-stats-mobile-scroll-hint">
            {showSalaryCapCost || showLeagueStatusColumn
              ? "Swipe sideways for league actions and the full stat line. Tap a heading to sort. Names stay pinned."
              : "Swipe sideways for the full stat line. Tap a heading to sort. Names stay pinned."}
          </p>
          <div className="public-stats-mobile-split">
            <div className="public-stats-mobile-frozen">
              <div className="public-stats-mobile-frozen-head">
                <div className="public-stats-mobile-rank">
                  <SortableColumnHeader label="RK" column="rank" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div className="public-stats-mobile-name-head">
                  <SortableColumnHeader label="Name" column="name" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" compact />
                </div>
              </div>
              {flatList.map((w, rowIndex) => {
                const roster = wrestlerRosterFromBrand(w.brand);
                const brandStyle = BRAND_STYLES[roster] ?? BRAND_STYLES.Other;
                const isChamp = Boolean(w.currentChampionship?.trim());
                return (
                  <div
                    key={w.id}
                    className={`public-stats-mobile-frozen-row${rowIndex % 2 === 1 ? " is-alt" : ""}${sortColumn === "rank" || sortColumn === "name" ? " is-sorted" : ""}`}
                  >
                    <div className="public-stats-mobile-rank">{rankByWrestlerId.get(w.id) ?? "—"}</div>
                    <Link
                      href={wrestlerProfileHref(w.id, leagueSlug, wrestlerProfileFrom ?? undefined)}
                      className="public-stats-mobile-name"
                      style={{ borderLeftColor: brandStyle.showBg }}
                    >
                      <span className="public-stats-mobile-name-text">
                        {w.name || w.id}
                        {isChamp ? (
                          <span className="public-stats-mobile-champ" aria-label="Current champion">
                            {" "}
                            (c)
                          </span>
                        ) : null}
                        {isInjured(w.status) ? (
                          <span className="public-stats-mobile-inj" aria-label="Injured">
                            {" "}
                            INJ
                          </span>
                        ) : null}
                      </span>
                    </Link>
                  </div>
                );
              })}
            </div>
            <div className="public-stats-mobile-scroll">
              <div
                className="public-stats-mobile-scroll-head"
                style={{ gridTemplateColumns: mobileStatsScrollGrid }}
              >
                {showSalaryCapCost ? (
                  <>
                    <div>
                      <SortableColumnHeader label="Val" column="salaryCapCost" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                    </div>
                    <div title="Add or drop">A/D</div>
                  </>
                ) : showLeagueStatusColumn ? (
                  <div>Status</div>
                ) : null}
                <div className="is-section-start">
                  <SortableColumnHeader label="TOT" column="totalPoints" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="MW" column="mw" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="W" column="win" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="L" column="loss" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div className="is-section-end">
                  <SortableColumnHeader label="D" column="nc" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div className="is-section-start">
                  <SortableColumnHeader label="R/S" column="rsPoints" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="PLE" column="plePoints" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="Belt" column="beltPoints" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="PPM" column="ppm" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="W%" column="winPct" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div className="is-section-end">
                  <SortableColumnHeader label="L%" column="lossPct" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                {showRosteredPercent ? (
                  <div>
                    <SortableColumnHeader label="% Ros." column="rosteredPct" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                  </div>
                ) : null}
                <div>
                  <SortableColumnHeader label="Brand" column="roster" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="G" column="gender" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="Age" column="age" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="DQW" column="dqw" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div>
                  <SortableColumnHeader label="DQL" column="dql" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
                <div className="is-section-end">
                  <SortableColumnHeader label="DQ%" column="dqPct" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="center" compact />
                </div>
              </div>
              {flatList.map((w, rowIndex) => {
                const pts = getPointsForPeriod(w, pointsPeriod);
                const ms = getMatchStatsForPeriod(w, pointsPeriod);
                const roster = wrestlerRosterFromBrand(w.brand);
                const rosterShort = mobileListRosterAbbrev(roster);
                const age = calculateAge(w.dob);
                const ppm = ms.mw > 0 ? ((pts.rsPoints + pts.plePoints) / ms.mw).toFixed(1) : "—";
                const winPct = ms.mw > 0 ? ((ms.win / ms.mw) * 100).toFixed(1) : "—";
                const lossPct = ms.mw > 0 ? ((ms.loss / ms.mw) * 100).toFixed(1) : "—";
                const dqPct = ms.mw > 0 ? (((ms.dqw + ms.dql) / ms.mw) * 100).toFixed(1) : "—";
                const sorted = (column: SortColumn) => (sortColumn === column ? " is-sorted" : "");
                const owner = rosterByWrestler?.[w.id];
                return (
                  <div
                    key={w.id}
                    className={`public-stats-mobile-scroll-row${rowIndex % 2 === 1 ? " is-alt" : ""}`}
                    style={{ gridTemplateColumns: mobileStatsScrollGrid }}
                  >
                    {showSalaryCapCost ? (
                      <>
                        <div className={`public-stats-mobile-value${sorted("salaryCapCost")}`}>
                          {w.salary_cap_cost != null ? `$${w.salary_cap_cost}` : "—"}
                        </div>
                        <div>
                          {leagueSlug && salaryCapRosterActions ? (
                            <SalaryCapTableAddDrop
                              wrestlerId={w.id}
                              wrestlerName={w.name}
                              isOnMyRoster={myRosterIdSet.has(w.id)}
                              tradeLocked={tradeLockedSet.has(w.id)}
                              salaryCapCost={w.salary_cap_cost}
                              compact
                            />
                          ) : (
                            "—"
                          )}
                        </div>
                      </>
                    ) : showLeagueStatusColumn ? (
                      <div>
                        {owner ? (
                          <div className="public-stats-mobile-status" title={owner.ownerName}>
                            <span className="public-stats-mobile-status-name">{owner.ownerName}</span>
                            {leagueSlug ? (
                              <Link
                                href={`/leagues/${encodeURIComponent(leagueSlug)}/team?proposeTradeTo=${encodeURIComponent(owner.ownerUserId)}`}
                                className="public-stats-mobile-icon-btn"
                                title="Propose trade"
                                aria-label={`Propose trade with ${owner.ownerName}`}
                              >
                                ⇄
                              </Link>
                            ) : null}
                          </div>
                        ) : leagueSlug ? (
                          <div className="public-stats-mobile-status">
                            <Link
                              href={`/leagues/${encodeURIComponent(leagueSlug)}/team?addFa=${encodeURIComponent(w.id)}`}
                              className="public-stats-mobile-add"
                              title="Add — choose who to drop"
                              aria-label={`Add ${w.name || w.id}`}
                            >
                              + Add
                            </Link>
                            <Link
                              href={`/leagues/${encodeURIComponent(leagueSlug)}/watchlist?add=${encodeURIComponent(w.id)}`}
                              className="public-stats-mobile-icon-btn"
                              title="Watchlist"
                              aria-label="Add to watch list"
                            >
                              ⚑
                            </Link>
                          </div>
                        ) : (
                          "FA"
                        )}
                      </div>
                    ) : null}
                    <div className={`is-total is-section-start${sorted("totalPoints")}`}>
                      {formatFantasyPoints(pts.totalPoints)}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                      <RtsNxtPointSuffix w={w} />
                    </div>
                    <div className={sorted("mw")}>
                      {ms.mw}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" />
                    </div>
                    <div className={sorted("win")}>
                      {ms.win}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" />
                    </div>
                    <div className={sorted("loss")}>
                      {ms.loss}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" />
                    </div>
                    <div className={`is-section-end${sorted("nc")}`}>
                      {ms.nc}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" />
                    </div>
                    <div className={`is-section-start${sorted("rsPoints")}`}>
                      {formatFantasyPoints(pts.rsPoints)}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                      <RtsNxtPointSuffix w={w} />
                    </div>
                    <div className={sorted("plePoints")}>
                      {formatFantasyPoints(pts.plePoints)}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                      <RtsNxtPointSuffix w={w} />
                    </div>
                    <div className={sorted("beltPoints")}>
                      {formatFantasyPoints(pts.beltPoints)}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                      <RtsNxtPointSuffix w={w} />
                    </div>
                    <div className={sorted("ppm")}>
                      {ppm}
                      {ppm !== "—" ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="ppm" /> : null}
                      {ppm !== "—" ? <RtsNxtPointSuffix w={w} /> : null}
                    </div>
                    <div className={sorted("winPct")}>
                      {winPct}
                      {winPct !== "—" ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /> : null}
                    </div>
                    <div className={`is-section-end${sorted("lossPct")}`}>
                      {lossPct}
                      {lossPct !== "—" ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /> : null}
                    </div>
                    {showRosteredPercent ? (
                      <div className={sorted("rosteredPct")} title={rosteredPercentTitle(w.rosteredTeamCount, rosteredTeamTotal)}>
                        {formatRosteredPercent(w.rosteredPercent)}
                      </div>
                    ) : null}
                    <div className={sorted("roster")}>{rosterShort}</div>
                    <div className={sorted("gender")}>{normalizeGender(w.gender)}</div>
                    <div className={sorted("age")}>{age != null ? age : "—"}</div>
                    <div className={sorted("dqw")}>
                      {ms.dqw}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" />
                    </div>
                    <div className={sorted("dql")}>
                      {ms.dql}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" />
                    </div>
                    <div className={`is-section-end${sorted("dqPct")}`}>
                      {dqPct}
                      {dqPct !== "—" ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {mobileViewToggleEnabled && displayMode === "table" && !showMobileMatchRecord && (
        <div style={{ overflowX: "auto", WebkitOverflowScrolling: "touch" }}>
          <table
            style={{
              width: "100%",
              minWidth: 1320,
              borderCollapse: "collapse",
              fontSize: 11,
              lineHeight: 1.2,
              color: "var(--color-text)",
            }}
          >
            <thead>
              <tr style={{ textAlign: "left", color: "var(--color-text-muted)", fontSize: 11, textTransform: "uppercase" }}>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="Roster" column="roster" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                {showSalaryCapCost ? (
                  <>
                    <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                      <SortableColumnHeader label="Rank" column="rank" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                    </th>
                    <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>Add/Drop</th>
                  </>
                ) : null}
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="Name" column="name" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                {!showSalaryCapCost ? (
                  <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                    <SortableColumnHeader label="Rank" column="rank" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                  </th>
                ) : null}
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="Gender" column="gender" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="Age" column="age" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                {showRosteredPercent ? (
                  <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                    <SortableColumnHeader label="% Ros." column="rosteredPct" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                  </th>
                ) : null}
                {showSalaryCapCost ? (
                  <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                    <SortableColumnHeader label="Value" column="salaryCapCost" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                  </th>
                ) : hideFactionColumn ? null : (
                  <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                    Status
                  </th>
                )}
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="R/S" column="rsPoints" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="PLE" column="plePoints" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="Belt" column="beltPoints" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="Total" column="totalPoints" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="PPM" column="ppm" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="MW" column="mw" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="W" column="win" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="W%" column="winPct" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="L" column="loss" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="L%" column="lossPct" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="NC" column="nc" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="DQW" column="dqw" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="DQL" column="dql" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
                <th style={{ padding: "6px 6px", borderBottom: "1px solid var(--color-border-light)" }}>
                  <SortableColumnHeader label="DQ%" column="dqPct" sortColumn={sortColumn} sortDir={sortDir} onSort={handleSort} align="left" />
                </th>
              </tr>
            </thead>
            <tbody>
              {flatList.map((w) => {
                const pts = getPointsForPeriod(w, pointsPeriod);
                const ms = getMatchStatsForPeriod(w, pointsPeriod);
                const roster = wrestlerRosterFromBrand(w.brand);
                const rosterShort = mobileListRosterAbbrev(roster);
                const isChamp = Boolean(w.currentChampionship?.trim());
                const age = calculateAge(w.dob);
                const statusText = rosterByWrestler?.[w.id]?.ownerName ?? "FA";
                const ppm = ms.mw > 0 ? ((pts.rsPoints + pts.plePoints) / ms.mw).toFixed(1) : "—";
                const winPct = ms.mw > 0 ? ((ms.win / ms.mw) * 100).toFixed(1) : "—";
                const lossPct = ms.mw > 0 ? ((ms.loss / ms.mw) * 100).toFixed(1) : "—";
                const dqPct = ms.mw > 0 ? (((ms.dqw + ms.dql) / ms.mw) * 100).toFixed(1) : "—";
                return (
                  <tr key={w.id} style={{ borderBottom: "1px solid var(--color-border-light)" }}>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{rosterShort}</td>
                    {showSalaryCapCost ? (
                      <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{rankByWrestlerId.get(w.id) ?? "—"}</td>
                    ) : null}
                    {showSalaryCapCost && leagueSlug && salaryCapRosterActions ? (
                      <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>
                        <SalaryCapTableAddDrop
                          wrestlerId={w.id}
                          wrestlerName={w.name}
                          isOnMyRoster={myRosterIdSet.has(w.id)}
                          tradeLocked={tradeLockedSet.has(w.id)}
                          salaryCapCost={w.salary_cap_cost}
                        />
                      </td>
                    ) : showSalaryCapCost ? (
                      <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>—</td>
                    ) : null}
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap", fontWeight: 600 }}>
                      <Link
                        href={wrestlerProfileHref(w.id, leagueSlug, wrestlerProfileFrom ?? undefined)}
                        style={{ color: "var(--color-blue)", textDecoration: "none" }}
                      >
                        {w.name || w.id}
                        {isChamp ? (
                          <span style={{ fontWeight: 700, color: "var(--color-text-muted)" }} aria-label="Current champion">
                            {" "}
                            (c)
                          </span>
                        ) : null}
                      </Link>
                    </td>
                    {!showSalaryCapCost ? (
                      <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{rankByWrestlerId.get(w.id) ?? "—"}</td>
                    ) : null}
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{normalizeGender(w.gender)}</td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{age != null ? age : "—"}</td>
                    {showRosteredPercent ? (
                      <td
                        style={{ padding: "7px 6px", whiteSpace: "nowrap" }}
                        title={rosteredPercentTitle(w.rosteredTeamCount, rosteredTeamTotal)}
                      >
                        {formatRosteredPercent(w.rosteredPercent)}
                      </td>
                    ) : null}
                    {showSalaryCapCost ? (
                      <td style={{ padding: "7px 6px", whiteSpace: "nowrap", fontWeight: 800, color: "#166534" }}>
                        {w.salary_cap_cost != null ? `$${w.salary_cap_cost}` : "—"}
                      </td>
                    ) : hideFactionColumn ? null : (
                      <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>
                        {leagueSlug && !rosterByWrestler?.[w.id] ? (
                          <Link
                            href={`/leagues/${encodeURIComponent(leagueSlug)}/team?addFa=${encodeURIComponent(w.id)}`}
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              minHeight: 28,
                              padding: "4px 8px",
                              borderRadius: 6,
                              background: "var(--color-blue)",
                              color: "#fff",
                              fontSize: 11,
                              fontWeight: 700,
                              textDecoration: "none",
                            }}
                            title="Add — choose who to drop"
                            aria-label={`Add ${w.name || w.id}`}
                          >
                            + Add
                          </Link>
                        ) : (
                          statusText
                        )}
                      </td>
                    )}
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>
                      {formatFantasyPoints(pts.rsPoints)}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                      <RtsNxtPointSuffix w={w} />
                    </td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>
                      {formatFantasyPoints(pts.plePoints)}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                      <RtsNxtPointSuffix w={w} />
                    </td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>
                      {formatFantasyPoints(pts.beltPoints)}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                      <RtsNxtPointSuffix w={w} />
                    </td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap", fontWeight: 700 }}>
                      {formatFantasyPoints(pts.totalPoints)}
                      <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                      <RtsNxtPointSuffix w={w} />
                    </td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>
                      {ppm}
                      {ppm !== "—" ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="ppm" /> : null}
                      {ppm !== "—" ? <RtsNxtPointSuffix w={w} /> : null}
                    </td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{ms.mw}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{ms.win}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{winPct}{winPct !== "—" ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /> : null}</td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{ms.loss}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{lossPct}{lossPct !== "—" ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /> : null}</td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{ms.nc}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{ms.dqw}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{ms.dql}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></td>
                    <td style={{ padding: "7px 6px", whiteSpace: "nowrap" }}>{dqPct}{dqPct !== "—" ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /> : null}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Desktop: single grid — one row definition for left + right so heights always match */}
      {(() => {
        const gridTemplateRows =
          "40px 40px " + flatList.map(() => `minmax(${BODY_ROW_HEIGHT}px, auto)`).join(" ");
        const cellBorder = "1px solid " + BORDER_TABLE;
        const scrollCols = scrollHeaders.map((h) => h.minW + "px").join(" ");
        return (
          <div
            className="wrestler-list-table-wrap"
            style={{
              display: showTable && !mobileViewToggleEnabled ? "grid" : "none",
              border: "1px solid " + BORDER_TABLE,
              borderRadius: 8,
              overflow: "hidden",
              background: ROW_BG_MAIN,
              gridTemplateColumns: stickyTotalWidth + "px 1fr",
              gridTemplateRows,
            }}
          >
            {/* Left column: one grid row per table row */}
            <div style={{ gridColumn: 1, gridRow: 1, display: "grid", gridTemplateColumns: stickyGridCols, borderBottom: cellBorder }}>
              {stickyColumns.map((col) => (
                <div key={col.id} style={{ ...thBase, borderRight: cellBorder, borderBottom: "none" }} />
              ))}
            </div>
            <div style={{ gridColumn: 1, gridRow: 2, display: "grid", gridTemplateColumns: stickyGridCols, borderBottom: cellBorder }}>
              {stickyColumns.map((col) => {
                const isSortable = col.sortKey != null;
                const style: React.CSSProperties = {
                  ...thBase,
                  textAlign: col.align,
                  borderRight: cellBorder,
                  borderBottom: "none",
                  display: "flex",
                  alignItems: "center",
                };
                if (!isSortable) return <div key={col.id} style={style}>{col.label}</div>;
                return (
                  <div key={col.id} style={style}>
                    <SortableColumnHeader
                      label={col.label}
                      column={col.sortKey as SortColumn}
                      sortColumn={sortColumn}
                      sortDir={sortDir}
                      onSort={handleSort}
                      align={col.align}
                    />
                  </div>
                );
              })}
            </div>
            {flatList.map((w, rowIndex) => {
              const roster = wrestlerRosterFromBrand(w.brand);
              const style = BRAND_STYLES[roster] ?? BRAND_STYLES.Other;
              const brandLogo = BRAND_LOGO_URLS[roster];
              const rowBg = rowIndex % 2 === 0 ? ROW_BG_MAIN : ROW_BG_ALT;
              const cellBase: React.CSSProperties = {
                borderRight: cellBorder,
                background: rowBg,
                color: "#1a1a1a",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              };
              return (
                <div
                  key={w.id}
                  style={{
                    gridColumn: 1,
                    gridRow: rowIndex + 3,
                    display: "grid",
                    gridTemplateColumns: stickyGridCols,
                    borderBottom: cellBorder,
                    height: "100%",
                    alignItems: "stretch",
                  }}
                >
                  {stickyColumns.map((col) => {
                    if (col.id === "roster") {
                      return (
                        <div
                          key={col.id}
                          style={{
                            padding: 0,
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            borderRight: cellBorder,
                            background: style.showBg,
                          }}
                        >
                          {brandLogo ? (
                            <img
                              src={brandLogo}
                              alt={roster}
                              width={48}
                              height={48}
                              loading="lazy"
                              decoding="async"
                              style={{
                                display: "block",
                                width: "100%",
                                height: "100%",
                                maxWidth: "none",
                                maxHeight: "none",
                                objectFit: "contain",
                                transform: "rotate(-90deg)",
                              }}
                            />
                          ) : (
                            <span
                              style={{
                                writingMode: "vertical-rl",
                                transform: "rotate(-180deg)",
                                fontSize: 11,
                                fontWeight: 700,
                                letterSpacing: 0.5,
                                color: "#fff",
                              }}
                            >
                              {style.label}
                            </span>
                          )}
                        </div>
                      );
                    }
                    if (col.id === "rank") {
                      return (
                        <div
                          key={col.id}
                          style={{
                            ...cellBase,
                            padding: "10px 6px",
                            textAlign: "center",
                            fontWeight: 600,
                          }}
                        >
                          {rankByWrestlerId.get(w.id) ?? "—"}
                        </div>
                      );
                    }
                    if (col.id === "addDrop") {
                      return (
                        <div key={col.id} style={{ ...cellBase, padding: "8px 4px" }}>
                          {leagueSlug && salaryCapRosterActions ? (
                            <SalaryCapTableAddDrop
                              wrestlerId={w.id}
                              wrestlerName={w.name}
                              isOnMyRoster={myRosterIdSet.has(w.id)}
                              tradeLocked={tradeLockedSet.has(w.id)}
                              salaryCapCost={w.salary_cap_cost}
                            />
                          ) : (
                            "—"
                          )}
                        </div>
                      );
                    }
                    if (col.id === "image") {
                      return (
                        <div key={col.id} style={{ ...cellBase, padding: 6 }}>
                          <WrestlerHeadshotImage
                            src={w.image_url ?? null}
                            alt={w.name || w.id}
                            width={60}
                            height={60}
                            sizes="60px"
                            style={{
                              width: 60,
                              height: 60,
                              objectFit: "cover",
                              borderRadius: "50%",
                              display: "block",
                              background: BORDER_TABLE,
                            }}
                          />
                        </div>
                      );
                    }
                    if (col.id === "name") {
                      return (
                        <div
                          key={col.id}
                          style={{
                            ...cellBase,
                            padding: "8px 10px",
                            fontWeight: 600,
                            flexDirection: "column",
                            justifyContent: "center",
                            alignItems: "flex-start",
                            alignSelf: "stretch",
                            minWidth: 0,
                          }}
                        >
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <Link
                              href={wrestlerProfileHref(w.id, leagueSlug, wrestlerProfileFrom ?? undefined)}
                              style={{
                                color: "var(--color-blue)",
                                textDecoration: "none",
                                lineHeight: 1.3,
                                overflowWrap: "anywhere",
                              }}
                            >
                              {w.name || w.id}
                            </Link>
                            {isInjured(w.status) && (
                              <>
                                <InjuryBadge size={18} />
                                <span style={{ color: "#c00", fontWeight: 600, fontSize: 11 }}>INJ</span>
                              </>
                            )}
                          </span>
                          {w.currentChampionship && (
                            <div style={{ fontSize: 11, fontWeight: 500, color: "#b8860b", marginTop: 2 }}>
                              {w.currentChampionship}
                            </div>
                          )}
                          {w.personaDisplay && (
                            <div
                              style={{
                                fontSize: 11,
                                fontWeight: 400,
                                color: "var(--color-text-muted)",
                                fontStyle: "italic",
                                marginTop: 2,
                                lineHeight: 1.25,
                                overflowWrap: "anywhere",
                              }}
                            >
                              {w.personaDisplay}
                            </div>
                          )}
                        </div>
                      );
                    }
                    if (col.id === "titles") {
                      return (
                        <div key={col.id} style={{ ...cellBase, padding: 6, textAlign: "center" }}>
                          {w.championBeltImageUrl ? (
                            <img
                              src={w.championBeltImageUrl}
                              alt=""
                              width={56}
                              height={32}
                              aria-hidden
                              loading="lazy"
                              decoding="async"
                              style={{
                                width: 56,
                                height: 32,
                                objectFit: "contain",
                                display: "block",
                              }}
                            />
                          ) : null}
                        </div>
                      );
                    }
                    if (col.id === "value") {
                      return (
                        <div
                          key={col.id}
                          style={{
                            ...cellBase,
                            padding: "8px",
                            fontWeight: 800,
                            color: "#166534",
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {w.salary_cap_cost != null ? `$${w.salary_cap_cost}` : "—"}
                        </div>
                      );
                    }
                    if (col.id === "faction") {
                      return (
                        <div
                          key={col.id}
                          style={{
                            ...cellBase,
                            padding: "8px",
                            textAlign: "center",
                            flexDirection: "column",
                          }}
                        >
                          {rosterByWrestler?.[w.id] ? (
                            <>
                              <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 6, color: "var(--color-text-muted)" }}>
                                {rosterByWrestler[w.id].ownerName}
                              </div>
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                                {leagueSlug && (
                                  <Link
                                    href={`/leagues/${encodeURIComponent(leagueSlug)}/team?proposeTradeTo=${encodeURIComponent(rosterByWrestler[w.id].ownerUserId)}`}
                                    style={{
                                      width: 32,
                                      height: 32,
                                      borderRadius: "50%",
                                      background: "#e5e5e5",
                                      border: "none",
                                      color: "#000",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      textDecoration: "none",
                                    }}
                                    title="Propose trade"
                                    aria-label={`Propose trade with ${rosterByWrestler[w.id].ownerName}`}
                                  >
                                    <svg
                                      width="16"
                                      height="16"
                                      viewBox="0 0 16 16"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="1.8"
                                      strokeLinecap="round"
                                      strokeLinejoin="round"
                                      aria-hidden
                                    >
                                      <path d="M13 5H4M4 5L6 3M4 5l2 2" />
                                      <path d="M3 11h9M12 11l-2-2M12 11l-2 2" />
                                    </svg>
                                  </Link>
                                )}
                              </div>
                            </>
                          ) : (
                            <>
                              <div style={{ fontSize: 11, fontWeight: 600, marginBottom: 6, color: "var(--color-text-muted)" }}>FA</div>
                              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
                                <Link
                                  href={
                                    leagueSlug
                                      ? `/leagues/${encodeURIComponent(leagueSlug)}/team?addFa=${encodeURIComponent(w.id)}`
                                      : `/wrestlers/${encodeURIComponent(w.id)}`
                                  }
                                  style={{
                                    width: 32,
                                    height: 32,
                                    borderRadius: "50%",
                                    background: "var(--color-blue)",
                                    color: "#fff",
                                    display: "flex",
                                    alignItems: "center",
                                    justifyContent: "center",
                                    textDecoration: "none",
                                    fontWeight: 700,
                                    fontSize: 18,
                                    lineHeight: 1,
                                  }}
                                  title={leagueSlug ? "Add — choose who to drop" : "View wrestler"}
                                  aria-label={leagueSlug ? `Add ${w.name || w.id}` : `View ${w.name || w.id}`}
                                >
                                  +
                                </Link>
                                {leagueSlug ? (
                                  <Link
                                    href={`/leagues/${encodeURIComponent(leagueSlug)}/watchlist?add=${encodeURIComponent(w.id)}`}
                                    style={{
                                      width: 32,
                                      height: 32,
                                      borderRadius: "50%",
                                      background: "transparent",
                                      border: "1px solid " + BORDER_TABLE,
                                      color: "var(--color-text)",
                                      display: "flex",
                                      alignItems: "center",
                                      justifyContent: "center",
                                      textDecoration: "none",
                                      fontSize: 14,
                                    }}
                                    title="Watchlist"
                                    aria-label="Add to watch list"
                                  >
                                    ⚑
                                  </Link>
                                ) : null}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    }
                    return <div key={col.id} style={cellBase} />;
                  })}
                </div>
              );
            })}
            {/* Right column shares the outer row tracks (subgrid). A second grid with its own
                minmax() rows drifts on Windows once a name, persona, or faction wraps past 80px,
                so stats slide onto the wrestler above or below. */}
            <div
              style={{
                gridColumn: 2,
                gridRow: "1 / -1",
                minWidth: 0,
                display: "grid",
                gridTemplateRows: "subgrid",
                overflowX: "auto",
                WebkitOverflowScrolling: "touch",
                borderLeft: "1px solid " + BORDER_TABLE,
                background: HEADER_BG,
              }}
            >
              <div style={{ display: "grid", gridTemplateColumns: scrollCols, gridTemplateRows: "subgrid", gridRow: "1 / -1", width: scrollTotalWidth + "px", minWidth: scrollTotalWidth + "px" }}>
                <div style={{ gridRow: 1, display: "grid", gridTemplateColumns: scrollCols, borderBottom: cellBorder }}>
                  <div style={{ ...thBase, gridColumn: `1 / ${pointsStartCol}`, borderRight: cellBorder, borderBottom: cellBorder }} />
                  <div style={{ ...thBase, gridColumn: `${pointsStartCol} / ${matchesStartCol}`, textAlign: "center", borderLeft: SECTION_BORDER, borderRight: SECTION_BORDER, borderBottom: cellBorder }}>Points</div>
                  <div style={{ ...thBase, gridColumn: `${matchesStartCol} / -1`, textAlign: "center", borderLeft: SECTION_BORDER, borderRight: cellBorder, borderBottom: cellBorder }}>Matches</div>
                </div>
                <div style={{ gridRow: 2, display: "grid", gridTemplateColumns: scrollCols, borderBottom: cellBorder }}>
                  {scrollHeaders.map((h, i) => {
                    const isSortable = h.key != null;
                    const highlightTOT = wrestlerProfileFrom === "team" && h.key === "totalPoints";
                    const style: React.CSSProperties = {
                      ...thBase,
                      minWidth: h.minW,
                      textAlign: h.align,
                      borderRight: cellBorder,
                      borderBottom: cellBorder,
                      display: "flex",
                      alignItems: "center",
                      ...(h.key === "rsPoints" ? { borderLeft: SECTION_BORDER } : {}),
                      ...(h.key === "ppm" ? { borderRight: SECTION_BORDER } : {}),
                      ...(h.key === "mw" ? { borderLeft: SECTION_BORDER } : {}),
                      ...(highlightTOT ? TOT_HIGHLIGHT_STYLE : {}),
                    };
                    if (!isSortable) return <div key={i} style={style}>{h.label}</div>;
                    return (
                      <div key={i} style={style}>
                        <SortableColumnHeader
                          label={h.label}
                          column={h.key as SortColumn}
                          sortColumn={sortColumn}
                          sortDir={sortDir}
                          onSort={handleSort}
                          align={h.align}
                          highlightTOT={highlightTOT}
                        />
                      </div>
                    );
                  })}
                </div>
                {flatList.map((w, rowIndex) => {
                  const age = calculateAge(w.dob);
                  const pts = getPointsForPeriod(w, pointsPeriod);
                  const ms = getMatchStatsForPeriod(w, pointsPeriod);
                  const rowBg = rowIndex % 2 === 0 ? ROW_BG_MAIN : ROW_BG_ALT;
                  const cellStyle: React.CSSProperties = { borderRight: cellBorder, borderBottom: cellBorder, color: "#1a1a1a", background: rowBg, padding: "10px 8px", textAlign: "center", display: "flex", alignItems: "center", justifyContent: "center" };
                  const ppmVal = ms.mw > 0 ? ((pts.rsPoints + pts.plePoints) / ms.mw).toFixed(1) : "—";
                  return (
                    <div key={w.id} style={{ gridRow: rowIndex + 3, display: "grid", gridTemplateColumns: scrollCols, height: "100%", alignItems: "stretch" }}>
                      <div style={cellStyle}>{normalizeGender(w.gender)}</div>
                      <div style={cellStyle}>{age != null ? age : "—"}</div>
                      {showRosteredPercent ? (
                        <div
                          style={{ ...cellStyle, fontVariantNumeric: "tabular-nums", fontWeight: 700 }}
                          title={rosteredPercentTitle(w.rosteredTeamCount, rosteredTeamTotal)}
                        >
                          {formatRosteredPercent(w.rosteredPercent)}
                        </div>
                      ) : null}
                      <div style={{ ...cellStyle, fontWeight: 600, borderLeft: SECTION_BORDER }}>
                        {formatFantasyPoints(pts.rsPoints)}
                        <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                        <RtsNxtPointSuffix w={w} />
                      </div>
                      <div style={{ ...cellStyle, fontWeight: 600 }}>
                        {formatFantasyPoints(pts.plePoints)}
                        <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                        <RtsNxtPointSuffix w={w} />
                      </div>
                      <div style={{ ...cellStyle, fontWeight: 600 }}>
                        {formatFantasyPoints(pts.beltPoints)}
                        <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                        <RtsNxtPointSuffix w={w} />
                      </div>
                      <div style={{ ...cellStyle, ...(wrestlerProfileFrom === "team" ? TOT_HIGHLIGHT_STYLE : { fontWeight: 700 }) }}>
                        {formatFantasyPoints(pts.totalPoints)}
                        <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="points" />
                        <RtsNxtPointSuffix w={w} />
                      </div>
                      <div style={{ ...cellStyle, fontVariantNumeric: "tabular-nums", borderRight: SECTION_BORDER }}>
                        {ppmVal}
                        {ppmVal !== "—" ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="ppm" /> : null}
                        {ppmVal !== "—" ? <RtsNxtPointSuffix w={w} /> : null}
                      </div>
                      <div style={{ ...cellStyle, fontVariantNumeric: "tabular-nums", borderLeft: SECTION_BORDER }}>{ms.mw}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></div>
                      <div style={{ ...cellStyle, fontVariantNumeric: "tabular-nums" }}>{ms.win}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></div>
                      <div style={{ ...cellStyle, fontVariantNumeric: "tabular-nums" }}>{ms.mw > 0 ? ((ms.win / ms.mw) * 100).toFixed(1) : "—"}{ms.mw > 0 ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /> : null}</div>
                      <div style={{ ...cellStyle, fontVariantNumeric: "tabular-nums" }}>{ms.loss}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></div>
                      <div style={{ ...cellStyle, fontVariantNumeric: "tabular-nums" }}>{ms.mw > 0 ? ((ms.loss / ms.mw) * 100).toFixed(1) : "—"}{ms.mw > 0 ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /> : null}</div>
                      <div style={{ ...cellStyle, fontVariantNumeric: "tabular-nums" }}>{ms.nc}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></div>
                      <div style={{ ...cellStyle, fontVariantNumeric: "tabular-nums" }}>{ms.dqw}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></div>
                      <div style={{ ...cellStyle, fontVariantNumeric: "tabular-nums" }}>{ms.dql}<NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /></div>
                      <div style={{ ...cellStyle, fontVariantNumeric: "tabular-nums", borderRight: SECTION_BORDER }}>{ms.mw > 0 ? (((ms.dqw + ms.dql) / ms.mw) * 100).toFixed(1) : "—"}{ms.mw > 0 ? <NxtInclusionSuffix enabled={showNxtPointMarkers} w={w} period={pointsPeriod} mode="stats" /> : null}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}
        </>
      )}

      {isBoxscore && flatList.length > 0 && (
        <div className="wrestlers-boxscore-grid" role="list">
          {flatList.map((w) => {
            const roster = wrestlerRosterFromBrand(w.brand);
            const style = BRAND_STYLES[roster] ?? BRAND_STYLES.Other;
            return (
              <Link
                key={w.id}
                href={wrestlerProfileHref(w.id, leagueSlug, wrestlerProfileFrom ?? undefined)}
                className="wrestlers-boxscore-card"
                role="listitem"
              >
                <span className="wrestlers-boxscore-brand-pill" style={{ background: style.bg }}>
                  {roster === "Raw" || roster === "SmackDown" || roster === "NXT" ? roster : style.label}
                </span>
                <div className="wrestlers-boxscore-photo-wrap">
                  <WrestlerHeadshotImage
                    src={w.image_url ?? null}
                    alt=""
                    width={108}
                    height={108}
                    sizes="108px"
                    className="wrestlers-boxscore-photo"
                    style={{
                      width: 108,
                      height: 108,
                      borderRadius: "50%",
                      objectFit: "cover",
                      border: "2px solid #c5a059",
                      background: "#1a1d22",
                      display: "block",
                    }}
                  />
                  {isInjured(w.status) && (
                    <span className="wrestlers-boxscore-injury-badge">
                      <InjuryBadge size={20} />
                    </span>
                  )}
                </div>
                <BoxscoreCardIdentity gender={w.gender} nationality={w.nationality} />
                <div className="wrestlers-boxscore-card-name">{w.name || w.id}</div>
                {w.currentChampionship && (
                  <div className="wrestlers-boxscore-champ-line">{w.currentChampionship}</div>
                )}
              </Link>
            );
          })}
        </div>
      )}

      {flatList.length === 0 && (
        <p
          className={isBoxscore ? "wrestlers-boxscore-empty" : undefined}
          style={
            isBoxscore
              ? { marginTop: 16, textAlign: "center" }
              : { marginTop: 16, color: "var(--color-text-muted)", textAlign: "center" }
          }
        >
          No wrestlers match your filters. Try a different search or show filter, or Reset All.
        </p>
      )}

      {flatList.length > 0 && !isBoxscore && (
        <WrestlerTableLegend
          rtsNxtPointsFootnote={rtsNxtPointsFootnote}
          showRosteredPercent={showRosteredPercent}
          hideFactionColumn={hideFactionColumn}
          publicMobileMatchLabels={showMobileMatchRecord && isMobileFiltersUi}
        />
      )}

      <p
        className={`wrestler-list-footer${isBoxscore ? " wrestler-list-footer--boxscore" : ""}`}
        style={{ marginTop: 24, color: isBoxscore ? undefined : "#666" }}
      >
        {search || includedRosters.size < ALL_ROSTER_VALUES.length ? (
          <>Showing {flatList.length} of {totalCount} wrestlers.</>
        ) : (
          <>Total: {totalCount} wrestlers.</>
        )}{" "}
        {isBoxscore ? (
          <>
            Fantasy scoring: Draftastic. Headshots and roster data mirror{" "}
            <a
              href="https://prowrestlingboxscore.com/wrestlers"
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#c5a059" }}
            >
              Pro Wrestling Boxscore
            </a>
            ; tap a wrestler for their Draftastic profile.
          </>
        ) : (
          <>Use this pool when building your draft.</>
        )}
      </p>
    </>
  );

  if (showSalaryCapCost && leagueSlug && isSalaryCapRosterActionsConfig(salaryCapRosterActions)) {
    return (
      <SalaryCapTableActionsProvider leagueSlug={leagueSlug} config={salaryCapRosterActions}>
        {listContent}
      </SalaryCapTableActionsProvider>
    );
  }

  return listContent;
}
