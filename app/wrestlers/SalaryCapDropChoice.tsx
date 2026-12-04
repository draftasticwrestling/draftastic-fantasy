"use client";

import { useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { dropWrestlerAction } from "@/app/leagues/[slug]/team/actions";
import { reportSiteIssue } from "@/app/components/siteIssueReport";

export type SalaryCapDropChoiceWrestler = {
  id: string;
  name: string;
  cost: number;
};

export type SalaryCapMoveRoom = {
  budget: number;
  spent: number;
  weeklyAddRemaining: number;
  weeklyDropRemaining: number;
};

type Props = {
  leagueSlug: string;
  wrestler: SalaryCapDropChoiceWrestler;
  room: SalaryCapMoveRoom;
  onClose: () => void;
};

function laterRoom(room: SalaryCapMoveRoom, cost: number): number {
  return Math.max(0, room.budget - room.spent + cost);
}

function laterNotice(room: SalaryCapMoveRoom, cost: number): string {
  const left = laterRoom(room, cost);
  const cap = `You'll have $${left} left under your $${room.budget} cap to spend on free agents later.`;
  if (room.weeklyAddRemaining <= 0) {
    return `${cap} This week's add budget is used up, so that room waits until next week.`;
  }
  if (room.weeklyAddRemaining < left) {
    return `${cap} You can add $${room.weeklyAddRemaining} more this week. The rest waits until next week's add budget.`;
  }
  return `${cap} You can add free agents with that room now or later.`;
}

export function SalaryCapDropChoice({ leagueSlug, wrestler, room, onClose }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<"ask" | "confirm" | "done">("ask");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const blocked =
    wrestler.cost > room.weeklyDropRemaining
      ? `Dropping ${wrestler.name} costs $${wrestler.cost}, and $${room.weeklyDropRemaining} is left in this week's drop budget.`
      : null;
  const notice = laterNotice(room, wrestler.cost);

  const spendNow = () => {
    onClose();
    router.push(
      `/leagues/${encodeURIComponent(leagueSlug)}/wrestlers/free-agents?spendDrop=${encodeURIComponent(wrestler.id)}`
    );
  };

  const confirmDrop = () => {
    setError(null);
    startTransition(async () => {
      try {
        const result = await dropWrestlerAction(leagueSlug, wrestler.id);
        if (result.error) {
          setError(result.error);
          reportSiteIssue({ kind: "action_failed", section: "Salary cap", message: result.error });
          return;
        }
        setStep("done");
        router.refresh();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Drop failed. Try again.";
        setError(message);
        reportSiteIssue({ kind: "action_failed", section: "Salary cap", message });
      }
    });
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fa-add__backdrop" role="presentation" onClick={() => { if (!pending) onClose(); }}>
      <div
        className="fa-add__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="salary-drop-choice-title"
        onClick={(e) => e.stopPropagation()}
      >
        {blocked ? (
          <>
            <h2 id="salary-drop-choice-title">Can&apos;t drop {wrestler.name}</h2>
            <p className="fa-add__warn fa-add__warn--block">{blocked}</p>
            <div className="fa-add__actions">
              <button type="button" className="fa-add__back" onClick={onClose}>
                Close
              </button>
            </div>
          </>
        ) : step === "ask" ? (
          <>
            <h2 id="salary-drop-choice-title">Do you want to spend your cash now?</h2>
            <p>
              Dropping {wrestler.name} frees ${wrestler.cost}. Yes opens free agents so you can spend it before anything
              is final. No drops {wrestler.name} after you confirm and leaves that cap space for later.
            </p>
            <div className="fa-add__actions">
              <button type="button" className="fa-add__confirm" onClick={spendNow}>
                Yes
              </button>
              <button type="button" className="fa-add__back" onClick={() => setStep("confirm")}>
                No
              </button>
              <button type="button" className="fa-add__back" onClick={onClose}>
                Cancel
              </button>
            </div>
          </>
        ) : step === "confirm" ? (
          <>
            <h2 id="salary-drop-choice-title">Confirm this drop</h2>
            <p>This drop is saved when you confirm.</p>
            <div className="fa-add__summary">
              <div>
                <span className="fa-add__minus">−</span>
                Drop {wrestler.name} (${wrestler.cost})
              </div>
              <div>{notice}</div>
            </div>
            {error ? <p className="fa-add__warn fa-add__warn--block">{error}</p> : null}
            <div className="fa-add__actions">
              <button type="button" className="fa-add__confirm" disabled={pending} onClick={confirmDrop}>
                {pending ? "Dropping…" : "Confirm drop"}
              </button>
              <button type="button" className="fa-add__back" disabled={pending} onClick={() => setStep("ask")}>
                Go back
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="salary-drop-choice-title">{wrestler.name} dropped</h2>
            <p>{notice}</p>
            <div className="fa-add__actions">
              <button
                type="button"
                className="fa-add__confirm"
                onClick={() => {
                  onClose();
                  router.push(`/leagues/${encodeURIComponent(leagueSlug)}/wrestlers/free-agents`);
                }}
              >
                Add free agents
              </button>
              <button type="button" className="fa-add__back" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
}
