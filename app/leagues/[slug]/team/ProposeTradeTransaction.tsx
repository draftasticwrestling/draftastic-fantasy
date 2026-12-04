"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import WrestlerHeadshotImage from "@/app/components/WrestlerHeadshotImage";
import { reportSiteIssue } from "@/app/components/siteIssueReport";
import { wrestlerRosterFromBrand } from "@/lib/wrestlerRosterFromBrand";
import { proposeTradeAction } from "./actions";

export type TradeWrestlerCard = {
  id: string;
  name: string;
  brand: string | null;
  imageUrl: string | null;
};

type Partner = { id: string; name: string };

type Props = {
  leagueSlug: string;
  partners: Partner[];
  initialPartnerId?: string;
  myRoster: TradeWrestlerCard[];
  rostersByUserId: Record<string, TradeWrestlerCard[]>;
  lockedIds: string[];
};

function namesOf(roster: TradeWrestlerCard[], ids: string[]): string[] {
  return ids.map((id) => roster.find((w) => w.id === id)?.name ?? id);
}

export function ProposeTradeTransaction({
  leagueSlug,
  partners,
  initialPartnerId,
  myRoster,
  rostersByUserId,
  lockedIds,
}: Props) {
  const router = useRouter();
  const locked = useMemo(() => new Set(lockedIds), [lockedIds]);
  const initialPartner = partners.find((p) => p.id === initialPartnerId) ?? null;
  const [partnerId, setPartnerId] = useState(initialPartner?.id ?? "");
  const [giveIds, setGiveIds] = useState<string[]>([]);
  const [receiveIds, setReceiveIds] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const partner = partners.find((p) => p.id === partnerId) ?? null;
  const theirRoster = partner ? rostersByUserId[partner.id] ?? [] : [];
  const unknownPartner = Boolean(initialPartnerId) && !initialPartner;
  const canReview = Boolean(partner) && (giveIds.length > 0 || receiveIds.length > 0);

  function choosePartner(id: string) {
    setError(null);
    setReviewing(false);
    setReceiveIds([]);
    setPartnerId(id);
  }

  function toggle(list: string[], id: string, setList: (next: string[]) => void) {
    setError(null);
    setList(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  }

  function submit() {
    if (!partner || !canReview) return;
    startTransition(async () => {
      try {
        const result = await proposeTradeAction(leagueSlug, partner.id, giveIds, receiveIds);
        if (result.error) {
          setError(result.error);
          reportSiteIssue({ kind: "action_failed", section: "Trade proposal", message: result.error });
          setReviewing(false);
          return;
        }
        router.push(`/leagues/${encodeURIComponent(leagueSlug)}/team`);
        router.refresh();
      } catch (err) {
        const message = err instanceof Error ? err.message : "Trade proposal failed. Try again.";
        setError(message);
        reportSiteIssue({ kind: "action_failed", section: "Trade proposal", message });
        setReviewing(false);
      }
    });
  }

  const giveNames = namesOf(myRoster, giveIds);
  const receiveNames = namesOf(theirRoster, receiveIds);

  return (
    <div className="fa-add">
      <header className="fa-add__bar">
        <button type="button" className="fa-add__text-btn" onClick={() => router.back()}>
          Cancel
        </button>
        <h1>Propose trade</h1>
        <span />
      </header>

      {unknownPartner ? (
        <p className="fa-add__warn fa-add__warn--block" role="status">
          That manager is not in this league.
        </p>
      ) : null}

      {error ? (
        <p className="fa-add__warn fa-add__warn--block" role="alert">
          {error}
        </p>
      ) : null}

      {!partner ? (
        <>
          <p className="fa-add__section-label">Trade with</p>
          {partners.length === 0 ? (
            <p className="fa-add__sub">No other managers are in this league.</p>
          ) : (
            <ul className="fa-add__list">
              {partners.map((p) => (
                <li key={p.id}>
                  <button type="button" className="fa-add__row fa-add__partner" onClick={() => choosePartner(p.id)}>
                    <div className="fa-add__meta">
                      <div className="fa-add__name">{p.name}</div>
                      <div className="fa-add__sub">
                        {(rostersByUserId[p.id] ?? []).length} wrestlers
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <>
          <p className="fa-add__warn" role="status">
            Trading with {partner.name}. They can accept, decline, or counter. If you both agree, the GM approves the trade.
          </p>
          <button type="button" className="fa-add__text-btn" onClick={() => choosePartner("")}>
            Change
          </button>

          <p className="fa-add__section-label">You give</p>
          {myRoster.length === 0 ? (
            <p className="fa-add__sub">Your roster is empty.</p>
          ) : (
            <ul className="fa-add__list">
              {myRoster.map((row) => {
                const isLocked = locked.has(row.id);
                const on = giveIds.includes(row.id);
                return (
                  <li key={row.id} className="fa-add__row">
                    <button
                      type="button"
                      className={`fa-add__pick fa-add__pick--give${on ? " is-on" : ""}`}
                      disabled={isLocked || pending}
                      title={isLocked ? "Pending trade" : on ? `Remove ${row.name}` : `Give ${row.name}`}
                      onClick={() => toggle(giveIds, row.id, setGiveIds)}
                    >
                      {isLocked ? "Locked" : on ? "Giving" : "Give"}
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
                        {isLocked ? " · Pending trade" : ""}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <p className="fa-add__section-label">You receive</p>
          {theirRoster.length === 0 ? (
            <p className="fa-add__sub">Their roster is empty.</p>
          ) : (
            <ul className="fa-add__list">
              {theirRoster.map((row) => {
                const on = receiveIds.includes(row.id);
                return (
                  <li key={row.id} className="fa-add__row">
                    <button
                      type="button"
                      className={`fa-add__pick fa-add__pick--get${on ? " is-on" : ""}`}
                      disabled={pending}
                      title={on ? `Remove ${row.name}` : `Receive ${row.name}`}
                      onClick={() => toggle(receiveIds, row.id, setReceiveIds)}
                    >
                      {on ? "Getting" : "Get"}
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
                      <div className="fa-add__sub">{wrestlerRosterFromBrand(row.brand)}</div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}

          <button
            type="button"
            className="fa-add__open-spot fa-add__review"
            disabled={!canReview || pending}
            onClick={() => {
              setError(null);
              setReviewing(true);
            }}
          >
            Review trade
          </button>
        </>
      )}

      {reviewing && partner ? (
        <div className="fa-add__backdrop" role="presentation" onClick={() => !pending && setReviewing(false)}>
          <div
            className="fa-add__dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="fa-trade-confirm-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="fa-trade-confirm-title">Are you sure?</h2>
            <p>Propose this trade to {partner.name}.</p>
            <div className="fa-add__summary">
              <div>
                <span className="fa-add__minus">−</span> You give{" "}
                <strong>{giveNames.length > 0 ? giveNames.join(", ") : "nothing"}</strong>
              </div>
              <div>
                <span className="fa-add__plus">+</span> You receive{" "}
                <strong>{receiveNames.length > 0 ? receiveNames.join(", ") : "nothing"}</strong>
              </div>
            </div>
            <div className="fa-add__actions">
              <button type="button" className="fa-add__confirm" disabled={pending} onClick={submit}>
                {pending ? "Confirming…" : "Confirm"}
              </button>
              <button type="button" className="fa-add__back" disabled={pending} onClick={() => setReviewing(false)}>
                Go back
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
