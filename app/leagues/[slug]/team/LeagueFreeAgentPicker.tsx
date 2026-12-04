"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  compareSalaryCapPoolRows,
  SalaryCapPoolNameCell,
  SalaryCapPoolStatsCells,
  SalaryCapPoolTableHead,
  type SalaryCapPoolSortKey,
  type SalaryCapWrestlerOption,
} from "@/app/leagues/[slug]/salary-cap/SalaryCapRosterBuilder";
import { loadLeagueFreeAgentPoolAction, type LeagueFreeAgentPoolPayload } from "./actions";

type RosterWrestler = { id: string; name: string | null };

type Props = {
  leagueSlug: string;
  myRosterWrestlers: RosterWrestler[];
  rosterSize: number;
  tradeLockedWrestlerIds?: string[];
  initialWrestlerId?: string | null;
};

export function LeagueFreeAgentPicker({
  leagueSlug,
  initialWrestlerId,
}: Props) {
  const [open, setOpen] = useState(Boolean(initialWrestlerId?.trim()));
  const [poolData, setPoolData] = useState<LeagueFreeAgentPoolPayload | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingPool, setLoadingPool] = useState(false);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SalaryCapPoolSortKey>("total2026");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const router = useRouter();

  const loadPool = useCallback(async () => {
    setLoadError(null);
    setLoadingPool(true);
    try {
      const res = await loadLeagueFreeAgentPoolAction(leagueSlug);
      if ("error" in res) {
        setLoadError(res.error);
        setPoolData(null);
      } else {
        setPoolData(res);
      }
    } finally {
      setLoadingPool(false);
    }
  }, [leagueSlug]);

  useEffect(() => {
    if (open && !poolData && !loadingPool && !loadError) {
      void loadPool();
    }
  }, [open, poolData, loadingPool, loadError, loadPool]);

  const sortMult = sortDir === "asc" ? 1 : -1;

  const filteredPool = useMemo(() => {
    if (!poolData) return [];
    const q = search.trim().toLowerCase();
    return poolData.pool.filter(
      (w) => !q || w.name.toLowerCase().includes(q) || w.id.toLowerCase().includes(q)
    );
  }, [poolData, search]);

  const sortedAvailable = useMemo(() => {
    return [...filteredPool].sort((a, b) => compareSalaryCapPoolRows(a, b, sortKey, sortMult));
  }, [filteredPool, sortKey, sortMult]);

  function handleSort(key: SalaryCapPoolSortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir(key === "name" ? "asc" : "desc");
    }
  }

  function handleAddClick(w: SalaryCapWrestlerOption) {
    router.push(`/leagues/${encodeURIComponent(leagueSlug)}/team?addFa=${encodeURIComponent(w.id)}`);
  }

  const highlightId = initialWrestlerId?.trim();

  return (
    <div className="salary-cap-fa-picker">
      {!open ? (
        <button type="button" className="app-button" onClick={() => setOpen(true)}>
          Browse free agents
        </button>
      ) : (
        <>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 12,
              marginBottom: 12,
            }}
          >
            <button
              type="button"
              className="app-button app-button--secondary"
              style={{ fontSize: 13 }}
              onClick={() => setOpen(false)}
            >
              Close list
            </button>
            <button
              type="button"
              className="app-button app-button--secondary"
              style={{ fontSize: 13 }}
              disabled={loadingPool}
              onClick={() => void loadPool()}
            >
              {loadingPool ? "Refreshing…" : "Refresh list"}
            </button>
          </div>

          {poolData ? (
            <p style={{ margin: "0 0 12px", fontSize: 13, color: "var(--color-text-muted)", lineHeight: 1.5 }}>
              Headshots, brand, 2026 scoring splits, and titles. Adds take effect immediately (first come, first serve).
            </p>
          ) : null}

          {loadError ? <p style={{ color: "var(--color-red)", marginBottom: 12 }}>{loadError}</p> : null}

          {loadingPool && !poolData ? (
            <p style={{ color: "var(--color-text-muted)" }}>Loading wrestlers…</p>
          ) : null}

          {poolData ? (
            <div className="salary-cap-pool__header" style={{ marginBottom: 8 }}>
              <h3 style={{ fontSize: "1rem", margin: 0 }}>Available free agents</h3>
              <input
                type="search"
                className="salary-cap-pool__search"
                placeholder="Search name…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search free agents"
              />
            </div>
          ) : null}

          {poolData ? (
            <div className="salary-cap-pool__scroll">
              <table className="salary-cap-pool__table">
                <thead>
                  <SalaryCapPoolTableHead sortKey={sortKey} sortDir={sortDir} onSort={handleSort} showCost={false} />
                </thead>
                <tbody>
                  {sortedAvailable.map((w) => {
                    const rating = w.rating2k26 ?? w.rating2k25 ?? null;
                    const highlighted = highlightId === w.id;
                    return (
                      <tr
                        key={w.id}
                        className={
                          highlighted
                            ? "salary-cap-pool__row--champ"
                            : w.currentChampionship
                              ? "salary-cap-pool__row--champ"
                              : undefined
                        }
                      >
                        <SalaryCapPoolNameCell
                          name={w.name}
                          imageUrl={w.imageUrl}
                          brand={w.brand}
                          status={w.status}
                          currentChampionship={w.currentChampionship}
                          championBeltImageUrl={w.championBeltImageUrl}
                        />
                        <SalaryCapPoolStatsCells stats={w.stats2026} rating2k={rating} />
                        <td>
                          <button
                            type="button"
                            className="app-button"
                            style={{ fontSize: 12, padding: "4px 10px" }}
                            title="Add — choose who to drop"
                            onClick={() => handleAddClick(w)}
                          >
                            + Add
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {poolData && sortedAvailable.length === 0 ? (
            <p style={{ padding: 12, color: "var(--color-text-muted)" }}>
              {search.trim() ? "No wrestlers match your search." : "No free agents available."}
            </p>
          ) : null}
        </>
      )}

    </div>
  );
}
