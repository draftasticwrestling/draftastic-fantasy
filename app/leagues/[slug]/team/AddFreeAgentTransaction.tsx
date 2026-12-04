"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import WrestlerHeadshotImage from "@/app/components/WrestlerHeadshotImage";
import { reportSiteIssue } from "@/app/components/siteIssueReport";
import { genderFilterKey } from "@/lib/wrestlerGenderFilter";
import { wrestlerRosterFromBrand } from "@/lib/wrestlerRosterFromBrand";
import { addFreeAgentAction } from "./actions";

export type AddTransactionWrestler = {
  id: string;
  name: string;
  gender: string | null;
  brand: string | null;
  imageUrl: string | null;
  salaryCapCost: number | null;
};

type Props = {
  leagueSlug: string;
  incoming: AddTransactionWrestler | null;
  unavailableReason: string | null;
  roster: AddTransactionWrestler[];
  tradeLockedIds: string[];
  rosterSize: number;
  minFemale: number;
  minMale: number;
  isSalaryCap: boolean;
  budget: number | null;
  spent: number | null;
  weeklyAddRemaining: number | null;
};

type PendingDrop = { id: string; name: string; salaryCapCost: number | null } | null;

function genderBucket(gender: string | null): "F" | "M" | null {
  const key = genderFilterKey({ gender });
  return key === "U" ? null : key;
}

export function AddFreeAgentTransaction({
  leagueSlug,
  incoming,
  unavailableReason,
  roster,
  tradeLockedIds,
  rosterSize,
  minFemale,
  minMale,
  isSalaryCap,
  budget,
  spent,
  weeklyAddRemaining,
}: Props) {
  const router = useRouter();
  const [pendingDrop, setPendingDrop] = useState<PendingDrop | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const locked = useMemo(() => new Set(tradeLockedIds), [tradeLockedIds]);
  const rosterCount = roster.length;
  const seasonRemaining = budget != null && spent != null ? budget - spent : null;
  const incomingCost = incoming?.salaryCapCost ?? null;
  const weeklyBlocksAdd =
    isSalaryCap &&
    incomingCost != null &&
    weeklyAddRemaining != null &&
    incomingCost > weeklyAddRemaining;
  const rosterFull = rosterSize > 0 && rosterCount >= rosterSize;
  const capShort =
    isSalaryCap &&
    incomingCost != null &&
    seasonRemaining != null &&
    incomingCost > seasonRemaining;
  const mustDrop = rosterFull || capShort;
  const canAddWithoutDrop = Boolean(incoming) && !unavailableReason && !weeklyBlocksAdd && !mustDrop;

  function dropBlockReason(row: AddTransactionWrestler): string | null {
    if (!incoming) return "Choose a free agent first.";
    if (locked.has(row.id)) return "Pending trade";
    if (weeklyBlocksAdd) return "Weekly add budget exceeded";

    const dropGender = genderBucket(row.gender);
    const addGender = genderBucket(incoming.gender);
    let female = 0;
    let male = 0;
    for (const member of roster) {
      if (member.id === row.id) continue;
      const g = genderBucket(member.gender);
      if (g === "F") female += 1;
      else if (g === "M") male += 1;
    }
    if (addGender === "F") female += 1;
    else if (addGender === "M") male += 1;
    if (female < minFemale || male < minMale) return "Roster minimums";

    if (isSalaryCap && incomingCost != null && seasonRemaining != null) {
      const freed = row.salaryCapCost ?? 0;
      if (incomingCost > seasonRemaining + freed) return "Not enough cap room";
    }
    return null;
  }

  function openConfirm(drop: PendingDrop) {
    setError(null);
    setPendingDrop(drop);
  }

  function submit() {
    if (!incoming || pendingDrop === undefined) return;
    const dropId = pendingDrop?.id ?? null;
    startTransition(async () => {
      try {
        const result = await addFreeAgentAction(leagueSlug, incoming.id, dropId);
        if (result.error) {
          setError(result.error);
          reportSiteIssue({ kind: "action_failed", section: "Roster add", message: result.error });
          setPendingDrop(undefined);
          return;
        }
        router.push(`/leagues/${encodeURIComponent(leagueSlug)}/team`);
        router.refresh();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Add failed. Try again.";
        setError(message);
        reportSiteIssue({ kind: "action_failed", section: "Roster add", message });
        setPendingDrop(undefined);
      }
    });
  }

  const incomingName = incoming?.name ?? "this wrestler";
  const warning = weeklyBlocksAdd
    ? `${incomingName} costs $${incomingCost}, and $${weeklyAddRemaining} is left in this week's add budget.`
    : rosterFull
      ? `Roster is full (${rosterCount} of ${rosterSize}). Choose a wrestler to drop.`
      : capShort
        ? `${incomingName} costs $${incomingCost}. Drop someone to free cap room ($${seasonRemaining} left).`
        : rosterSize > 0
          ? `Open roster spot (${rosterCount} of ${rosterSize}). Add them straight away, or drop someone to swap.`
          : null;

  return (
    <div className="fa-add">
      <header className="fa-add__bar">
        <button type="button" className="fa-add__text-btn" onClick={() => router.back()}>
          Cancel
        </button>
        <h1>Add wrestler</h1>
        <span />
      </header>

      {unavailableReason ? (
        <p className="fa-add__warn" role="status">
          {unavailableReason}
        </p>
      ) : null}

      {incoming && !unavailableReason && warning ? (
        <p className={`fa-add__warn${mustDrop || weeklyBlocksAdd ? " fa-add__warn--block" : ""}`} role="status">
          {warning}
        </p>
      ) : null}

      {error ? (
        <p className="fa-add__warn fa-add__warn--block" role="alert">
          {error}
        </p>
      ) : null}

      {incoming ? (
        <>
          <p className="fa-add__section-label">Incoming</p>
          <article className="fa-add__card">
            <WrestlerHeadshotImage
              src={incoming.imageUrl}
              alt=""
              width={56}
              height={56}
              style={{ width: 56, height: 56, borderRadius: "50%", objectFit: "cover" }}
            />
            <div className="fa-add__meta">
              <div className="fa-add__name">{incoming.name}</div>
              <div className="fa-add__sub">
                {wrestlerRosterFromBrand(incoming.brand)}
                {incoming.salaryCapCost != null ? ` · $${incoming.salaryCapCost}` : ""}
                {unavailableReason ? "" : " · Free agent"}
              </div>
            </div>
          </article>
          {canAddWithoutDrop ? (
            <button type="button" className="fa-add__open-spot" onClick={() => openConfirm(null)}>
              Add without a drop
            </button>
          ) : null}
        </>
      ) : null}

      {unavailableReason ? null : (
      <>
      <p className="fa-add__section-label">Your roster</p>
      {roster.length === 0 ? (
        <p className="fa-add__sub">Your roster is empty.</p>
      ) : (
        <ul className="fa-add__list">
          {roster.map((row) => {
            const block = incoming && !unavailableReason ? dropBlockReason(row) : "Can't drop";
            return (
              <li key={row.id} className="fa-add__row">
                <button
                  type="button"
                  className="fa-add__drop"
                  disabled={Boolean(block) || pending || !incoming || Boolean(unavailableReason)}
                  title={block ?? `Drop ${row.name}`}
                  onClick={() => openConfirm({ id: row.id, name: row.name, salaryCapCost: row.salaryCapCost })}
                >
                  {block ? "Can't drop" : "Drop"}
                </button>
                <WrestlerHeadshotImage
                  src={row.imageUrl}
                  alt=""
                  width={44}
                  height={44}
                  style={{ width: 44, height: 44, borderRadius: "50%", objectFit: "cover" }}
                />
                <div className="fa-add__meta">
                  <div className="fa-add__name">{row.name}</div>
                  <div className="fa-add__sub">
                    {wrestlerRosterFromBrand(row.brand)}
                    {row.salaryCapCost != null ? ` · $${row.salaryCapCost}` : ""}
                    {block ? ` · ${block}` : ""}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      </>
      )}

      {pendingDrop !== undefined && incoming && !unavailableReason ? (
        <div className="fa-add__backdrop" role="presentation" onClick={() => !pending && setPendingDrop(undefined)}>
          <div
            className="fa-add__dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fa-add-confirm-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="fa-add-confirm-title">Are you sure?</h2>
            <p>Confirm this roster move.</p>
            <div className="fa-add__summary">
              <div>
                <span className="fa-add__plus">+</span> Claim <strong>{incoming.name}</strong>
              </div>
              {pendingDrop ? (
                <div>
                  <span className="fa-add__minus">−</span> Drop <strong>{pendingDrop.name}</strong>
                </div>
              ) : (
                <div>No wrestler dropped.</div>
              )}
            </div>
            <div className="fa-add__actions">
              <button type="button" className="fa-add__confirm" disabled={pending} onClick={submit}>
                {pending ? "Confirming…" : "Confirm"}
              </button>
              <button type="button" className="fa-add__back" disabled={pending} onClick={() => setPendingDrop(undefined)}>
                Go back
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
