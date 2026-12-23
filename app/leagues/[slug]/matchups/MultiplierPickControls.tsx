"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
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
  dirty: boolean;
  saving: boolean;
  message: string | null;
  toggleMultiply: (wrestlerId: string) => void;
  toggleBlock: (wrestlerId: string, ownerId: string) => void;
  save: () => void;
};

const MultiplierPickContext = createContext<Ctx | null>(null);

function samePicks(a: PickState, b: PickState) {
  return a.multiplierId === b.multiplierId && a.blockId === b.blockId && a.blockOwnerId === b.blockOwnerId;
}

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
  const initial: PickState = {
    multiplierId: initialMultiplierId,
    blockId: initialBlockId,
    blockOwnerId: initialBlockOwnerId,
  };
  const [picks, setPicks] = useState<PickState>(initial);
  const [savedPicks, setSavedPicks] = useState<PickState>(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const dirty = !samePicks(picks, savedPicks);

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  async function persist() {
    if (!open || saving || !dirty) return;
    const next = picks;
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
        setMessage(result.error);
        return;
      }
      setSavedPicks(next);
      setMessage("Saved. Hidden from opponents until Raw starts.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save those picks.");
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
    dirty,
    saving,
    message,
    toggleMultiply: (wrestlerId: string) => {
      if (!open || saving || locked) return;
      setMessage(null);
      setPicks((current) => ({
        ...current,
        multiplierId: current.multiplierId === wrestlerId ? null : wrestlerId,
      }));
    },
    toggleBlock: (wrestlerId: string, ownerId: string) => {
      if (!open || saving || locked) return;
      setMessage(null);
      setPicks((current) => {
        const clearing = current.blockId === wrestlerId && current.blockOwnerId === ownerId;
        return {
          ...current,
          blockId: clearing ? null : wrestlerId,
          blockOwnerId: clearing ? null : ownerId,
        };
      });
    },
    save: () => {
      void persist();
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
  const hasSavedPick = Boolean(ctx.picks.multiplierId || ctx.picks.blockId);
  return (
    <div className="multiplier-pick-status">
      <p>
        {mode === "multiply" ? (
          <>
            Check <strong>2x</strong> next to the wrestler you want to multiply this week, then click <strong>Save</strong>.
          </>
        ) : mode === "block" ? (
          <>
            Check <strong>Block</strong> next to the wrestler you want to keep from scoring this week, then click <strong>Save</strong>.
          </>
        ) : (
          <>
            Check <strong>2x</strong> next to one wrestler on your roster, and <strong>Block</strong> next to one
            wrestler on your opponent&apos;s roster to keep them from scoring this week, then click <strong>Save</strong>.
          </>
        )}
        {lockLabel ? ` Picks lock at ${lockLabel}.` : ""}
      </p>
      {!ctx.open ? (
        <p>{ctx.locked ? "Picks are locked for this week." : "Picks open after the previous week's last show is completed."}</p>
      ) : (
        <div className="multiplier-pick-status__actions">
          <button
            type="button"
            className="multiplier-pick-save"
            disabled={!ctx.dirty || ctx.saving}
            onClick={() => ctx.save()}
          >
            {ctx.saving ? "Saving…" : "Save"}
          </button>
          {ctx.dirty ? (
            <p className="multiplier-pick-status__unsaved">Unsaved changes. Click Save to finish.</p>
          ) : ctx.message ? (
            <p>{ctx.message}</p>
          ) : hasSavedPick ? (
            <p>Saved. Hidden from opponents until Raw starts.</p>
          ) : (
            <p>Picks are not saved until you click Save.</p>
          )}
        </div>
      )}
      {ctx.open && ctx.message && ctx.dirty ? <p>{ctx.message}</p> : null}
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
  if (!ctx || !wrestlerId || ctx.locked) return null;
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
          ? `${kind === "multiply" ? `Multiply ${wrestlerName}` : `Block ${wrestlerName} so they earn no points this week`}. ${used}.`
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
