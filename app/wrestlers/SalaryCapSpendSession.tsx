"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { submitSalaryCapSpendAction } from "@/app/leagues/[slug]/team/actions";
import { reportSiteIssue } from "@/app/components/siteIssueReport";
import type { SalaryCapRosterActionsConfig } from "@/lib/salaryCapRosterActionsTypes";

export type SpendPiece = { id: string; name: string; cost: number };

type SalaryCapSpendContextValue = {
  active: true;
  pending: boolean;
  drop: SpendPiece;
  adds: SpendPiece[];
  toSpend: number;
  remaining: number;
  spotsLeft: number;
  blockReason: string | null;
  addBlockReason: (cost: number | null, wrestlerId: string) => string | null;
  toggleAdd: (piece: SpendPiece) => void;
};

const SalaryCapSpendContext = createContext<SalaryCapSpendContextValue | null>(null);

export function useSalaryCapSpendSession(): SalaryCapSpendContextValue | null {
  return useContext(SalaryCapSpendContext);
}

type Props = {
  leagueSlug: string;
  dropId: string;
  config: SalaryCapRosterActionsConfig;
  children: ReactNode;
};

function storageKey(leagueSlug: string): string {
  return `draftastic-salary-spend:${leagueSlug}`;
}

export function SalaryCapSpendSession({ leagueSlug, dropId, config, children }: Props) {
  const router = useRouter();
  const [adds, setAdds] = useState<SpendPiece[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const dropRow = config.myRosterWrestlers.find((w) => w.id === dropId) ?? null;
  const drop: SpendPiece = {
    id: dropId,
    name: dropRow?.name?.trim() || dropId,
    cost: dropRow?.salaryCapCost ?? 0,
  };
  const tradeLocked = config.tradeLockedWrestlerIds.includes(dropId);
  const rosterCount = config.myRosterIds.length;
  const openSpots = Math.max(0, config.rosterSize - rosterCount + (dropRow ? 1 : 0));
  const capRoom = Math.max(0, config.budget - config.spent + (dropRow?.salaryCapCost ?? 0));
  const toSpend = dropRow ? Math.min(config.weeklyAddRemaining, capRoom) : 0;
  const spentOnAdds = adds.reduce((sum, piece) => sum + piece.cost, 0);
  const remaining = Math.max(0, toSpend - spentOnAdds);
  const spotsLeft = Math.max(0, openSpots - adds.length);

  const blockReason = !dropRow
    ? "That wrestler is not on your roster."
    : tradeLocked
      ? `${drop.name} is in a pending trade, so this drop can't be submitted.`
      : drop.cost > config.weeklyDropRemaining
        ? `Dropping ${drop.name} costs $${drop.cost}, and $${config.weeklyDropRemaining} is left in this week's drop budget.`
        : null;

  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey(leagueSlug));
      if (!raw) return;
      const parsed = JSON.parse(raw) as { dropId?: string; adds?: SpendPiece[] };
      if (parsed.dropId !== dropId || !Array.isArray(parsed.adds)) return;
      setAdds(
        parsed.adds.filter(
          (piece) => piece && typeof piece.id === "string" && typeof piece.cost === "number" && piece.cost > 0
        )
      );
    } catch {
      /* ignore a bad saved cart */
    }
  }, [leagueSlug, dropId]);

  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey(leagueSlug), JSON.stringify({ dropId, adds }));
    } catch {
      /* private mode */
    }
  }, [leagueSlug, dropId, adds]);

  const addBlockReason = useCallback(
    (cost: number | null, wrestlerId: string): string | null => {
      if (blockReason) return blockReason;
      if (adds.some((piece) => piece.id === wrestlerId)) return null;
      if (cost == null || !Number.isFinite(cost) || cost <= 0) return "No salary cap value";
      if (config.myRosterIds.includes(wrestlerId)) return "Already on your roster";
      if (spotsLeft <= 0) return "No roster spot left";
      if (cost > remaining) return `Costs $${cost}. $${remaining} left.`;
      return null;
    },
    [adds, blockReason, config.myRosterIds, remaining, spotsLeft]
  );

  const toggleAdd = useCallback((piece: SpendPiece) => {
    setError(null);
    setAdds((current) => {
      if (current.some((row) => row.id === piece.id)) return current.filter((row) => row.id !== piece.id);
      return [...current, piece];
    });
  }, []);

  function cancel() {
    try {
      sessionStorage.removeItem(storageKey(leagueSlug));
    } catch {
      /* ignore */
    }
    router.push(`/leagues/${encodeURIComponent(leagueSlug)}/team`);
  }

  function confirm() {
    if (blockReason) return;
    setError(null);
    startTransition(async () => {
      try {
        const result = await submitSalaryCapSpendAction(
          leagueSlug,
          drop.id,
          adds.map((piece) => piece.id)
        );
        if (result.error) {
          setError(result.error);
          reportSiteIssue({ kind: "action_failed", section: "Salary cap spend", message: result.error });
          if (/not on your roster/i.test(result.error)) {
            router.replace(`/leagues/${encodeURIComponent(leagueSlug)}/wrestlers/free-agents`);
            router.refresh();
          }
          return;
        }
        try {
          sessionStorage.removeItem(storageKey(leagueSlug));
        } catch {
          /* ignore */
        }
        router.push(`/leagues/${encodeURIComponent(leagueSlug)}/team`);
        router.refresh();
      } catch (err) {
        const message = err instanceof Error ? err.message : "That move failed. Try again.";
        setError(message);
        reportSiteIssue({ kind: "action_failed", section: "Salary cap spend", message });
        router.refresh();
      }
    });
  }

  const value = useMemo<SalaryCapSpendContextValue>(
    () => ({
      active: true,
      pending,
      drop,
      adds,
      toSpend,
      remaining,
      spotsLeft,
      blockReason,
      addBlockReason,
      toggleAdd,
    }),
    [pending, drop, adds, toSpend, remaining, spotsLeft, blockReason, addBlockReason, toggleAdd]
  );

  const spotLabel = spotsLeft === 1 ? "1 spot left" : `${spotsLeft} spots left`;

  return (
    <SalaryCapSpendContext.Provider value={value}>
      <div style={{ paddingBottom: 168 }}>{children}</div>
      <div className="spend-bar">
        <div className="spend-bar__inner">
          <p className="spend-bar__drop">
            Dropping <strong>{drop.name}</strong>
            {drop.cost > 0 ? ` ($${drop.cost})` : ""}
          </p>
          {blockReason ? (
            <p className="spend-bar__block" role="status">
              {blockReason}
            </p>
          ) : (
            <p className="spend-bar__left">
              ${remaining} left to spend
              <span>
                {" "}
                of ${toSpend} · {spotLabel}
              </span>
            </p>
          )}
          {adds.length > 0 ? (
            <ul className="spend-bar__chips">
              {adds.map((piece) => (
                <li key={piece.id}>
                  <button type="button" onClick={() => toggleAdd(piece)} disabled={pending}>
                    {piece.name} ${piece.cost} ×
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
          <div className="spend-bar__actions">
            <button
              type="button"
              className="fa-add__confirm"
              disabled={Boolean(blockReason) || pending}
              onClick={() => {
                setError(null);
                setConfirming(true);
              }}
            >
              Submit
            </button>
            <button type="button" className="fa-add__back" disabled={pending} onClick={cancel}>
              Cancel
            </button>
          </div>
        </div>
      </div>

      {confirming ? (
        <div className="fa-add__backdrop" role="presentation" onClick={() => !pending && setConfirming(false)}>
          <div
            className="fa-add__dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="spend-confirm-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="spend-confirm-title">Are you sure?</h2>
            <p>Confirm this roster move. Nothing has been saved yet.</p>
            <div className="fa-add__summary">
              <div>
                <span className="fa-add__minus">−</span> Drop <strong>{drop.name}</strong>
                {drop.cost > 0 ? ` ($${drop.cost})` : ""}
              </div>
              {adds.length > 0 ? (
                adds.map((piece) => (
                  <div key={piece.id}>
                    <span className="fa-add__plus">+</span> Claim <strong>{piece.name}</strong> (${piece.cost})
                  </div>
                ))
              ) : (
                <div>No free agents added.</div>
              )}
              {!blockReason ? <div>${remaining} still unspent.</div> : null}
            </div>
            {error ? (
              <p className="fa-add__warn fa-add__warn--block" role="alert">
                {error}
              </p>
            ) : null}
            <div className="fa-add__actions">
              <button type="button" className="fa-add__confirm" disabled={pending || Boolean(blockReason)} onClick={confirm}>
                {pending ? "Confirming…" : "Confirm"}
              </button>
              <button type="button" className="fa-add__back" disabled={pending} onClick={() => setConfirming(false)}>
                Go back
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </SalaryCapSpendContext.Provider>
  );
}
