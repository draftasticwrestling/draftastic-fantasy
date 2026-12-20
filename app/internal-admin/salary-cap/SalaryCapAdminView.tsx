"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  CURRENT_SALARY_CAP_BOOK,
  type SiteAdminSalaryCapLeague,
  type SiteAdminSalaryCapRow,
} from "@/lib/internalAdmin/siteAdminSalaryCapShared";

const VALUE_TIERS = [25, 20, 15, 10, 5] as const;
const ROSTERS = ["Raw", "SmackDown", "NXT"] as const;

type Scope = "not-in" | "all";

function money(value: number | null): string {
  return value == null ? "—" : `$${value}`;
}

function leagueOptionLabel(league: SiteAdminSalaryCapLeague): string {
  const membership = league.isMember ? "you are in" : "not in";
  return `${league.name} · ${league.bookLabel} · ${membership}`;
}

export function SalaryCapAdminView({
  leagues,
  selectedSlug,
  scope,
  viewingCurrentBook,
  bookLabel,
  currentBookLabel,
  selectedLeague,
  rows,
}: {
  leagues: SiteAdminSalaryCapLeague[];
  selectedSlug: string;
  scope: Scope;
  viewingCurrentBook: boolean;
  bookLabel: string;
  currentBookLabel: string;
  selectedLeague: SiteAdminSalaryCapLeague | null;
  rows: SiteAdminSalaryCapRow[];
}) {
  const [query, setQuery] = useState("");
  const [roster, setRoster] = useState<(typeof ROSTERS)[number] | "all">("all");
  const [value, setValue] = useState<number | "all">("all");
  const [changedOnly, setChangedOnly] = useState(false);

  const visibleLeagues = useMemo(() => {
    if (scope === "all") return leagues;
    return leagues.filter((league) => !league.isMember || league.slug === selectedSlug);
  }, [leagues, scope, selectedSlug]);

  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter((row) => {
        if (q && !row.name.toLowerCase().includes(q) && !row.id.toLowerCase().includes(q)) return false;
        if (roster !== "all" && row.roster !== roster) return false;
        if (value !== "all" && row.bookCost !== value) return false;
        if (changedOnly && row.bookCost === row.currentCost) return false;
        return true;
      })
      .sort((a, b) => {
        const costA = a.bookCost ?? Number.NEGATIVE_INFINITY;
        const costB = b.bookCost ?? Number.NEGATIVE_INFINITY;
        if (costA !== costB) return costB - costA;
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      });
  }, [rows, query, roster, value, changedOnly]);

  const tierCounts = useMemo(() => {
    const counts: Record<number, number> = { 5: 0, 10: 0, 15: 0, 20: 0, 25: 0 };
    for (const row of rows) {
      if (row.bookCost != null) counts[row.bookCost] = (counts[row.bookCost] ?? 0) + 1;
    }
    return counts;
  }, [rows]);

  const changedCount = useMemo(
    () => rows.filter((row) => row.bookCost !== row.currentCost).length,
    [rows]
  );

  const hrefFor = (next: { league?: string; scope?: Scope }) => {
    const sp = new URLSearchParams();
    const nextScope = next.scope ?? scope;
    const nextLeague = next.league ?? selectedSlug;
    if (nextScope !== "not-in") sp.set("scope", nextScope);
    if (nextLeague && nextLeague !== CURRENT_SALARY_CAP_BOOK) sp.set("league", nextLeague);
    const s = sp.toString();
    return s ? `/internal-admin/salary-cap?${s}` : "/internal-admin/salary-cap";
  };

  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 18 }}>
        <Link
          href={hrefFor({ scope: "not-in" })}
          className="app-link"
          style={{
            padding: "6px 10px",
            borderRadius: 8,
            border: "1px solid var(--color-border)",
            textDecoration: "none",
            fontWeight: scope === "not-in" ? 700 : 500,
            background: scope === "not-in" ? "var(--color-blue-bg)" : "transparent",
          }}
        >
          Leagues you are not in
        </Link>
        <Link
          href={hrefFor({ scope: "all" })}
          className="app-link"
          style={{
            padding: "6px 10px",
            borderRadius: 8,
            border: "1px solid var(--color-border)",
            textDecoration: "none",
            fontWeight: scope === "all" ? 700 : 500,
            background: scope === "all" ? "var(--color-blue-bg)" : "transparent",
          }}
        >
          All salary cap leagues
        </Link>
      </div>

      <form
        method="get"
        action="/internal-admin/salary-cap"
        style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBottom: 18, alignItems: "flex-end" }}
      >
        {scope !== "not-in" ? <input type="hidden" name="scope" value={scope} /> : null}
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600, minWidth: 320 }}>
          Price book
          <select
            name="league"
            defaultValue={selectedSlug}
            className="admin-article-select"
            aria-label="Salary cap price book"
            onChange={(event) => event.currentTarget.form?.requestSubmit()}
            style={{ minWidth: 280, maxWidth: "100%", padding: "8px 10px" }}
          >
            <option value={CURRENT_SALARY_CAP_BOOK}>Current book — {currentBookLabel} (new leagues)</option>
            {visibleLeagues.map((league) => (
              <option key={league.id} value={league.slug}>
                {leagueOptionLabel(league)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="admin-article-submit">
          View
        </button>
      </form>

      <p style={{ color: "var(--color-text-muted)", marginBottom: 14, maxWidth: 720, lineHeight: 1.5 }}>
        {viewingCurrentBook ? (
          <>
            Showing the live <strong>{bookLabel}</strong> copied by salary cap leagues created after the latest monthly
            refresh. Existing leagues keep the book they started with.
          </>
        ) : selectedLeague ? (
          <>
            Showing frozen values for <strong>{selectedLeague.name}</strong>
            {` (${selectedLeague.bookLabel}${
              selectedLeague.isMember ? "; you are in this league" : "; you are not in this league"
            }). Created ${selectedLeague.created_at.slice(0, 10)}.`}
            {changedCount === 0
              ? " These values match the current book."
              : changedCount === 1
                ? " 1 wrestler differs from the current book."
                : ` ${changedCount} wrestlers differ from the current book.`}
          </>
        ) : null}
      </p>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 16 }} role="group" aria-label="Filter by value">
        {VALUE_TIERS.map((tier) => {
          const active = value === tier;
          return (
            <button
              key={tier}
              type="button"
              aria-pressed={active}
              onClick={() => setValue(active ? "all" : tier)}
              style={{
                border: active ? "1px solid var(--color-blue)" : "1px solid var(--color-border)",
                borderRadius: 8,
                padding: "6px 10px",
                background: active ? "var(--color-blue-bg)" : "var(--color-bg-card)",
                color: "var(--color-text)",
                fontSize: 13,
                fontWeight: active ? 700 : 500,
                cursor: "pointer",
              }}
            >
              ${tier}: <strong>{tierCounts[tier] ?? 0}</strong>
            </button>
          );
        })}
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 16, alignItems: "flex-end" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 }}>
          Search
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Wrestler name"
            style={{ padding: "8px 10px", minWidth: 200 }}
          />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 }}>
          Roster
          <select
            value={roster}
            onChange={(event) => setRoster(event.target.value as (typeof ROSTERS)[number] | "all")}
            style={{ padding: "8px 10px" }}
          >
            <option value="all">All</option>
            {ROSTERS.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 4, fontSize: 13, fontWeight: 600 }}>
          Value
          <select
            value={value === "all" ? "all" : String(value)}
            onChange={(event) => setValue(event.target.value === "all" ? "all" : Number(event.target.value))}
            style={{ padding: "8px 10px" }}
          >
            <option value="all">All</option>
            {VALUE_TIERS.map((tier) => (
              <option key={tier} value={tier}>
                ${tier}
              </option>
            ))}
          </select>
        </label>
        {!viewingCurrentBook ? (
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600, paddingBottom: 8 }}>
            <input type="checkbox" checked={changedOnly} onChange={(event) => setChangedOnly(event.target.checked)} />
            Changed vs current book
          </label>
        ) : null}
      </div>

      <p style={{ color: "var(--color-text-muted)", fontSize: 13, marginBottom: 8 }}>
        {filteredRows.length} wrestler{filteredRows.length === 1 ? "" : "s"}
      </p>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--color-border)", textAlign: "left" }}>
              <th style={{ padding: "10px 8px" }}>Wrestler</th>
              <th style={{ padding: "10px 8px" }}>Roster</th>
              <th style={{ padding: "10px 8px" }}>Status</th>
              <th style={{ padding: "10px 8px" }}>{viewingCurrentBook ? "Value" : "League value"}</th>
              {!viewingCurrentBook ? <th style={{ padding: "10px 8px" }}>Current book</th> : null}
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row) => {
              const changed = !viewingCurrentBook && row.bookCost !== row.currentCost;
              return (
                <tr key={row.id} style={{ borderBottom: "1px solid var(--color-border)" }}>
                  <td style={{ padding: "8px", fontWeight: 600 }}>{row.name}</td>
                  <td style={{ padding: "8px", color: "var(--color-text-muted)" }}>{row.roster}</td>
                  <td style={{ padding: "8px", color: "var(--color-text-muted)" }}>{row.status ?? "—"}</td>
                  <td style={{ padding: "8px", fontWeight: 700 }}>{money(row.bookCost)}</td>
                  {!viewingCurrentBook ? (
                    <td
                      style={{
                        padding: "8px",
                        color: changed ? "var(--color-text)" : "var(--color-text-muted)",
                        fontWeight: changed ? 700 : 400,
                      }}
                    >
                      {money(row.currentCost)}
                      {changed ? " · changed" : ""}
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
