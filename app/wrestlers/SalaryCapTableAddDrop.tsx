"use client";

import type { CSSProperties } from "react";
import Link from "next/link";
import { useSalaryCapSpendSession } from "./SalaryCapSpendSession";
import { useSalaryCapTableActions } from "./SalaryCapTableActionsProvider";

type Props = {
  wrestlerId: string;
  wrestlerName: string | null;
  isOnMyRoster: boolean;
  tradeLocked?: boolean;
  salaryCapCost?: number | null;
  compact?: boolean;
};

export function WrestlerCardAddButton({
  leagueSlug,
  wrestlerId,
  wrestlerName,
  salaryCapCost = null,
}: {
  leagueSlug: string;
  wrestlerId: string;
  wrestlerName: string | null;
  salaryCapCost?: number | null;
}) {
  const spend = useSalaryCapSpendSession();
  const name = wrestlerName || wrestlerId;
  if (spend?.active) {
    const picked = spend.adds.some((piece) => piece.id === wrestlerId);
    const reason = spend.addBlockReason(salaryCapCost ?? null, wrestlerId);
    return (
      <button
        type="button"
        className={`wrestler-card-add${picked ? " is-on" : ""}`}
        disabled={Boolean(reason) || spend.pending}
        aria-pressed={picked}
        title={reason ?? (picked ? `Remove ${name}` : `Add ${name} for $${salaryCapCost ?? "—"}`)}
        aria-label={picked ? `Remove ${name}` : `Add ${name}`}
        onClick={() => {
          if (salaryCapCost == null || reason) return;
          spend.toggleAdd({ id: wrestlerId, name, cost: salaryCapCost });
        }}
      >
        {picked ? "Added" : "+ Add"}
      </button>
    );
  }
  const href = `/leagues/${encodeURIComponent(leagueSlug)}/team?addFa=${encodeURIComponent(wrestlerId)}`;
  return (
    <Link
      href={href}
      className="wrestler-card-add"
      title="Add — choose who to drop"
      aria-label={`Add ${name}`}
    >
      + Add
    </Link>
  );
}

export function SalaryCapTableAddDrop({
  wrestlerId,
  wrestlerName,
  isOnMyRoster,
  tradeLocked = false,
  salaryCapCost = null,
  compact = false,
}: Props) {
  const actions = useSalaryCapTableActions();
  const spend = useSalaryCapSpendSession();
  const name = wrestlerName || wrestlerId;
  const cost = salaryCapCost ?? 5;
  const dropBtnStyle: CSSProperties = {
    fontSize: compact ? 10 : 11,
    fontWeight: 700,
    padding: compact ? "2px 6px" : "4px 8px",
    borderRadius: 6,
    lineHeight: 1.2,
    whiteSpace: "nowrap",
    cursor: "pointer",
    border: "none",
  };
  const addBtnStyle: CSSProperties = {
    fontSize: compact ? 10 : 11,
    fontWeight: 700,
    padding: compact ? "2px 6px" : "4px 8px",
    lineHeight: 1.2,
    whiteSpace: "nowrap",
  };

  if (!actions) {
    return <span style={{ fontSize: 10, color: "var(--color-text-muted)" }}>—</span>;
  }

  const { pending, requestDrop, leagueSlug, getAddButtonState } = actions;

  if (isOnMyRoster) {
    if (tradeLocked) {
      return (
        <span style={{ fontSize: 10, color: "var(--color-text-muted)" }} title="Pending trade">
          Locked
        </span>
      );
    }
    return (
      <button
        type="button"
        disabled={pending}
        style={{ ...dropBtnStyle, background: "#fee2e2", color: "#991b1b", border: "1px solid #fecaca" }}
        title={`Drop ${name}`}
        onClick={() => requestDrop(wrestlerId, name)}
      >
        Drop
      </button>
    );
  }

  if (spend?.active) {
    const picked = spend.adds.some((piece) => piece.id === wrestlerId);
    const reason = spend.addBlockReason(salaryCapCost, wrestlerId);
    return (
      <button
        type="button"
        disabled={Boolean(reason) || spend.pending || pending}
        aria-pressed={picked}
        title={reason ?? (picked ? `Remove ${name}` : `Add ${name} for $${cost}`)}
        onClick={() => {
          if (salaryCapCost == null || reason) return;
          spend.toggleAdd({ id: wrestlerId, name, cost });
        }}
        style={{
          ...addBtnStyle,
          borderRadius: 6,
          border: picked ? "1px solid #166534" : "none",
          background: picked ? "#dcfce7" : "var(--color-blue)",
          color: picked ? "#166534" : "#fff",
          cursor: reason ? "not-allowed" : "pointer",
          opacity: reason ? 0.55 : 1,
        }}
      >
        {picked ? "Added" : "+ Add"}
      </button>
    );
  }

  const href = `/leagues/${encodeURIComponent(leagueSlug)}/team?addFa=${encodeURIComponent(wrestlerId)}`;
  const { disabledReason } = getAddButtonState(cost, wrestlerId);

  return (
    <Link
      href={href}
      style={{
        ...addBtnStyle,
        borderRadius: 6,
        border: "none",
        background: "var(--color-blue)",
        color: "#fff",
        textDecoration: "none",
        display: "inline-flex",
        alignItems: "center",
      }}
      title={disabledReason ?? `Add ${name}`}
    >
      + Add
    </Link>
  );
}
