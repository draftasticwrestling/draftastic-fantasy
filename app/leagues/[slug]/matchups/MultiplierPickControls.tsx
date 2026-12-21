"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { saveMultiplierPickAction } from "./actions";

export type MultiplierWrestlerUse = {
  canMultiply: boolean;
  canBlock: boolean;
  multipliersUsed: number;
  blocksUsed: number;
};

type PickState = {
  multiplierId: string | null;
  blockId: string | null;
  blockOwnerId: string | null;
};

type Ctx = {
  leagueSlug: string;
  weekStart: string;
  viewerUserId: string;
  open: boolean;
  locked: boolean;
  uses: Record<string, MultiplierWrestlerUse>;
  picks: PickState;
  saving: boolean;
  message: string | null;
  toggleMultiply: (wrestlerId: string) => void;
  toggleBlock: (wrestlerId: string, ownerId: string) => void;
};

const MultiplierPickContext = createContext<Ctx | null>(null);

export function MultiplierPickProvider({
  leagueSlug,
  weekStart,
  viewerUserId,
  open,
  locked,
  uses,
  initialMultiplierId,
  initialBlockId,
  initialBlockOwnerId,
  children,
}: {
  leagueSlug: string;
  weekStart: string;
  viewerUserId: string;
  open: boolean;
  locked: boolean;
  uses: Record<string, MultiplierWrestlerUse>;
  initialMultiplierId: string | null;
  initialBlockId: string | null;
  initialBlockOwnerId: string | null;
  children: ReactNode;
}) {
  const [picks, setPicks] = useState<PickState>({
    multiplierId: initialMultiplierId,
    blockId: initialBlockId,
    blockOwnerId: initialBlockOwnerId,
  });
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function persist(next: PickState) {
    const previous = picks;
    setPicks(next);
    setSaving(true);
    setMessage(null);
    try {
      const result = await saveMultiplierPickAction({
        leagueSlug,
        weekStart,
        multiplierWrestlerId: next.multiplierId,
        blockWrestlerId: next.blockId,
        blockTargetUserId: next.blockOwnerId,
      });
      if (result.error) {
        setPicks(previous);
        setMessage(result.error);
        return;
      }
      setMessage("Saved. Hidden from opponents until Raw starts.");
    } catch (error) {
      setPicks(previous);
      setMessage(error instanceof Error ? error.message : "Could not save that pick.");
    } finally {
      setSaving(false);
    }
  }

  const value: Ctx = {
    leagueSlug,
    weekStart,
    viewerUserId,
    open,
    locked,
    uses,
    picks,
    saving,
    message,
    toggleMultiply: (wrestlerId: string) => {
      if (!open || saving) return;
      const nextId = picks.multiplierId === wrestlerId ? null : wrestlerId;
      void persist({ ...picks, multiplierId: nextId });
    },
    toggleBlock: (wrestlerId: string, ownerId: string) => {
      if (!open || saving) return;
      const clearing = picks.blockId === wrestlerId && picks.blockOwnerId === ownerId;
      void persist({
        ...picks,
        blockId: clearing ? null : wrestlerId,
        blockOwnerId: clearing ? null : ownerId,
      });
    },
  };

  return <MultiplierPickContext.Provider value={value}>{children}</MultiplierPickContext.Provider>;
}

export function MultiplierPickStatus({
  lockLabel,
  mode = "both",
}: {
  lockLabel: string | null;
  mode?: "both" | "multiply" | "block";
}) {
  const ctx = useContext(MultiplierPickContext);
  if (!ctx) return null;
  return (
    <div className="multiplier-pick-status">
      <p>
        {mode === "multiply" ? (
          <>
            Check <strong>2x</strong> next to the wrestler you want to multiply this week.
          </>
        ) : mode === "block" ? (
          <>
            Check <strong>Block</strong> next to the wrestler you want to block this week.
          </>
        ) : (
          <>
            Check <strong>2x</strong> next to one wrestler on your roster, and <strong>Block</strong> next to one
            wrestler on your opponent&apos;s roster.
          </>
        )}
        {lockLabel ? ` Picks lock at ${lockLabel}.` : ""}
      </p>
      {!ctx.open ? (
        <p>{ctx.locked ? "Picks are locked for this week." : "Picks open after the previous week's last show is completed."}</p>
      ) : null}
      {ctx.message ? <p>{ctx.message}</p> : null}
    </div>
  );
}

export function MultiplierPickBox({
  wrestlerId,
  ownerId,
  wrestlerName,
  kind,
}: {
  wrestlerId: string;
  ownerId: string;
  wrestlerName: string;
  kind: "multiply" | "block";
}) {
  const ctx = useContext(MultiplierPickContext);
  if (!ctx || !wrestlerId) return null;
  const uses = ctx.uses[wrestlerId];
  const checked =
    kind === "multiply"
      ? ctx.picks.multiplierId === wrestlerId
      : ctx.picks.blockId === wrestlerId && ctx.picks.blockOwnerId === ownerId;
  const eligible = kind === "multiply" ? uses?.canMultiply !== false : uses?.canBlock !== false;
  const disabled = !ctx.open || ctx.saving || (!checked && !eligible);
  const used =
    kind === "multiply" ? `${uses?.multipliersUsed ?? 0}/2 multipliers used` : `${uses?.blocksUsed ?? 0}/2 blocks used`;
  const label = kind === "multiply" ? "2x" : "Block";
  return (
    <label
      className={`multiplier-pick-box multiplier-pick-box--${kind}`}
      title={
        eligible
          ? `${kind === "multiply" ? "Multiply" : "Block"} ${wrestlerName}. ${used}.`
          : `${wrestlerName} cannot be ${kind === "multiply" ? "multiplied" : "blocked"}. ${used}.`
      }
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onClick={(event) => {
          event.stopPropagation();
        }}
        onChange={(event) => {
          event.stopPropagation();
          if (kind === "multiply") ctx.toggleMultiply(wrestlerId);
          else ctx.toggleBlock(wrestlerId, ownerId);
        }}
      />
      <span>{label}</span>
    </label>
  );
}
