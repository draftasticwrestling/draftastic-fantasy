"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { respondToTradeAction } from "./actions";
import { reportSiteIssue } from "@/app/components/siteIssueReport";

type Choice = "accept" | "decline" | "counter";

export function TradeProposalRespond({
  leagueSlug,
  proposalId,
  proposalFromUserId,
  requiredDropCount,
  dropChoices,
}: {
  leagueSlug: string;
  proposalId: string;
  /** Used for Counter: propose a trade back to this user. */
  proposalFromUserId: string;
  requiredDropCount?: number;
  dropChoices?: { id: string; name: string }[];
}) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const [choice, setChoice] = useState<Choice | null>(null);
  const [selectedDropIds, setSelectedDropIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  const required = Math.max(0, requiredDropCount ?? 0);
  const choices = dropChoices ?? [];
  const canAccept = useMemo(() => {
    if (choice !== "accept" || required <= 0) return true;
    return selectedDropIds.length === required;
  }, [choice, required, selectedDropIds.length]);

  function close() {
    if (pending) return;
    setChoice(null);
    setSelectedDropIds([]);
    setError(null);
  }

  function toggleDrop(id: string) {
    setSelectedDropIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= required) return prev;
      return [...prev, id];
    });
  }

  function submit() {
    if (!choice) return;
    startTransition(async () => {
      try {
        if (choice === "counter") {
          const result = await respondToTradeAction(leagueSlug, proposalId, false);
          if (result.error) {
            setError(result.error);
            reportSiteIssue({ kind: "action_failed", section: "Trade response", message: result.error });
            return;
          }
          router.push(
            `/leagues/${encodeURIComponent(leagueSlug)}/team?proposeTradeTo=${encodeURIComponent(proposalFromUserId)}`
          );
          router.refresh();
          return;
        }
        const accept = choice === "accept";
        const result = await respondToTradeAction(
          leagueSlug,
          proposalId,
          accept,
          accept && required > 0 ? selectedDropIds : undefined
        );
        if (result.error) {
          setError(result.error);
          reportSiteIssue({ kind: "action_failed", section: "Trade response", message: result.error });
          return;
        }
        setChoice(null);
        setSelectedDropIds([]);
        router.refresh();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Trade response failed. Try again.";
        setError(message);
        reportSiteIssue({ kind: "action_failed", section: "Trade response", message });
      }
    });
  }

  const title =
    choice === "accept" ? "Accept this trade?" : choice === "decline" ? "Decline this trade?" : "Counter this trade?";
  const detail =
    choice === "counter"
      ? "This declines the offer and opens a new proposal back to that manager."
      : choice === "decline"
        ? "The other manager will see that you declined."
        : required > 0
          ? `Your roster would be over the limit. Choose ${required} wrestler${required === 1 ? "" : "s"} to drop.`
          : "Confirm this roster move.";

  return (
    <span style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
      <button type="button" className="fa-add__pick fa-add__pick--get" disabled={pending} onClick={() => setChoice("accept")}>
        Accept
      </button>
      <button type="button" className="fa-add__pick fa-add__pick--give" disabled={pending} onClick={() => setChoice("decline")}>
        Decline
      </button>
      <button type="button" className="fa-add__text-btn" disabled={pending} onClick={() => setChoice("counter")}>
        Counter
      </button>

      {choice ? (
        <div className="fa-add__backdrop" role="presentation" onClick={close}>
          <div
            className="fa-add__dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby={`trade-respond-${proposalId}`}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={`trade-respond-${proposalId}`}>{title}</h2>
            <p>{detail}</p>
            {error ? (
              <p className="fa-add__warn fa-add__warn--block" role="alert">
                {error}
              </p>
            ) : null}
            {choice === "accept" && required > 0 ? (
              <ul className="fa-add__list" style={{ marginBottom: 16 }}>
                {choices.map((w) => {
                  const on = selectedDropIds.includes(w.id);
                  return (
                    <li key={w.id} className="fa-add__row">
                      <button
                        type="button"
                        className={`fa-add__pick fa-add__pick--give${on ? " is-on" : ""}`}
                        disabled={pending || (!on && selectedDropIds.length >= required)}
                        onClick={() => toggleDrop(w.id)}
                      >
                        {on ? "Dropping" : "Drop"}
                      </button>
                      <div className="fa-add__meta">
                        <div className="fa-add__name">{w.name}</div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            <div className="fa-add__actions">
              <button type="button" className="fa-add__confirm" disabled={pending || !canAccept} onClick={submit}>
                {pending ? "Confirming…" : "Confirm"}
              </button>
              <button type="button" className="fa-add__back" disabled={pending} onClick={close}>
                Go back
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </span>
  );
}
