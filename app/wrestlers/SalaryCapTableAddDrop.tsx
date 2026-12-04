"use client";

import type { CSSProperties } from "react";
import Link from "next/link";
import { useSalaryCapTableActions } from "./SalaryCapTableActionsProvider";

type Props = {
  wrestlerId: string;
  wrestlerName: string | null;
  isOnMyRoster: boolean;
  tradeLocked?: boolean;
  salaryCapCost?: number | null;
};

const dropBtnStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  padding: "4px 8px",
  borderRadius: 6,
  lineHeight: 1.2,
  whiteSpace: "nowrap",
  cursor: "pointer",
  border: "none",
};

const addBtnStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 700,
  padding: "4px 8px",
  lineHeight: 1.2,
  whiteSpace: "nowrap",
};

export function WrestlerCardAddButton({
  leagueSlug,
  wrestlerId,
  wrestlerName,
}: {
  leagueSlug: string;
  wrestlerId: string;
  wrestlerName: string | null;
  salaryCapCost?: number | null;
}) {
  const name = wrestlerName || wrestlerId;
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
}: Props) {
  const actions = useSalaryCapTableActions();
  const name = wrestlerName || wrestlerId;
  const cost = salaryCapCost ?? 5;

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
