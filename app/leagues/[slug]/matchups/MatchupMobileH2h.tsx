import Image from "next/image";
import Link from "next/link";
import { formatMatchupTotalPts } from "@/lib/formatMatchupTotalPts";
import type { MatchupWlt } from "@/lib/leagueMatchups";
import type { LeagueMember } from "@/lib/leagues";
import { MatchupOwnerAvatarRing } from "./MatchupOwnerHeading";
import { MultiplierPickBox } from "./MultiplierPickControls";
import { MultiplierAvailability } from "./MultiplierAvailability";
import { MultiplierLockedMarks, type MultiplierLockedMark } from "./MultiplierLockedMarks";
import type { MultiplierWrestlerUse } from "./MultiplierPickControls";

export type MatchupMobileTeamMasthead = {
  userId: string;
  label: string;
  member: LeagueMember | null;
  total: number;
  eventPts: number;
  winBonus: number;
  beltBonus: number;
  isWinner: boolean;
  isBeltHolder: boolean;
  /** Cumulative faction points for the league season (same basis as standings). */
  seasonTotalPts: number;
  /** Season win-loss-tie, same basis as head-to-head standings. Omitted when the league does not use records. */
  record?: MatchupWlt | null;
};

export type MatchupMobileRosterRow = {
  slot: number;
  wrestlerId: string;
  name: string;
  points: number;
  eventPts: number;
  monthlyPts: number;
  multiplierBonusPts?: number;
  txnLines: string[];
  championTitles?: string | null;
  /** M/D when this wrestler was released during the selected week. */
  releasedLabel?: string | null;
};

function formatPts(n: number): string {
  if (!Number.isFinite(n)) return "0";
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(1);
}

function recordLabel(rec: MatchupWlt): string {
  return `${rec.w}-${rec.l}-${rec.t}`;
}

function recordAria(rec: MatchupWlt): string {
  return `${rec.w} ${rec.w === 1 ? "win" : "wins"}, ${rec.l} ${rec.l === 1 ? "loss" : "losses"}, ${rec.t} ${rec.t === 1 ? "tie" : "ties"}`;
}

function MatchupMobileWrestlerThumb({
  imageUrl,
  name,
}: {
  imageUrl: string | null | undefined;
  name: string;
}) {
  const trimmed = imageUrl?.trim();
  if (trimmed) {
    return (
      <Image
        src={trimmed}
        alt=""
        width={40}
        height={40}
        className="matchup-mobile-wrestler-thumb__img"
        sizes="40px"
      />
    );
  }
  return (
    <div className="matchup-mobile-wrestler-thumb__ph" aria-hidden>
      {(name.trim().charAt(0) || "?").toUpperCase()}
    </div>
  );
}

/** ESPN-style masthead: avatar outside, weekly score beside it, name under the score, share bar below. */
export function MatchupMobileH2hMasthead({
  teamA,
  teamB,
  centerLabel,
}: {
  teamA: MatchupMobileTeamMasthead;
  teamB: MatchupMobileTeamMasthead;
  centerLabel?: string | null;
}) {
  const sum = teamA.total + teamB.total;
  const leftShare = sum > 0 ? Math.round((teamA.total / sum) * 1000) / 10 : 50;
  const rightShare = sum > 0 ? Math.round((teamB.total / sum) * 1000) / 10 : 50;
  const leading = teamA.total > teamB.total ? "a" : teamB.total > teamA.total ? "b" : null;

  const side = (t: MatchupMobileTeamMasthead, which: "left" | "right") => {
    const lead = (which === "left" && leading === "a") || (which === "right" && leading === "b");
    return (
      <div className={`matchup-mobile-masthead__side matchup-mobile-masthead__side--${which}`}>
        <div className="matchup-mobile-masthead__avatar">
          <MatchupOwnerAvatarRing member={t.member} size={52} />
        </div>
        <div className="matchup-mobile-masthead__scoreblock">
          <div
            className={
              lead
                ? "matchup-mobile-masthead__score matchup-mobile-masthead__score--lead"
                : "matchup-mobile-masthead__score"
            }
          >
            {formatMatchupTotalPts(t.total)}
          </div>
          {t.record ? (
            <div className="matchup-mobile-masthead__record" aria-label={recordAria(t.record)}>
              {recordLabel(t.record)}
            </div>
          ) : (
            <div className="matchup-mobile-masthead__record">{formatMatchupTotalPts(t.seasonTotalPts)}</div>
          )}
        </div>
        <div className="matchup-mobile-masthead__name">{t.label}</div>
      </div>
    );
  };

  return (
    <div className="matchup-mobile-h2h-header">
      <div className="matchup-mobile-masthead">
        {side(teamA, "left")}
        {side(teamB, "right")}
        {centerLabel ? <div className="matchup-mobile-masthead__week">{centerLabel}</div> : null}
        <div className="matchup-mobile-masthead__share">
          <div className="matchup-mobile-masthead__track" aria-hidden>
            <div
              className="matchup-mobile-masthead__track-fill matchup-mobile-masthead__track-fill--left"
              style={{ width: `${leftShare}%` }}
            />
          </div>
          <span className="matchup-mobile-masthead__share-pct">{leftShare}%</span>
          <span className="matchup-mobile-masthead__share-label">Score share</span>
          <span className="matchup-mobile-masthead__share-pct">{rightShare}%</span>
          <div className="matchup-mobile-masthead__track" aria-hidden>
            <div
              className="matchup-mobile-masthead__track-fill matchup-mobile-masthead__track-fill--right"
              style={{ width: `${rightShare}%` }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

const MATCHUP_TITLE_SHORT: Record<string, string> = {
  "Undisputed WWE Championship": "Undisputed WWE",
  "WWE Women's Championship": "WWE Women's",
  "World Heavyweight Championship": "World Heavyweight",
  "Women's World Championship": "Women's World",
  "Women's IC Championship": "Women's IC",
  "Men's IC Championship": "Men's IC",
  "Women's US Championship": "Women's US",
  "Men's US Championship": "Men's US",
  "Raw Tag Team Championship": "Raw Tag",
  "SmackDown Tag Team Championship": "SmackDown Tag",
  "Women's Tag Team Championship": "Women's Tag",
  "NXT Women's North American Championship": "NXT Women's NA",
  "NXT North American Championship": "NXT NA",
  "NXT Women's Speed Championship": "NXT Women's Speed",
  "NXT Men's Speed Championship": "NXT Men's Speed",
  "NXT Tag Team Championship": "NXT Tag",
  "NXT Women's Championship": "NXT Women's",
  "NXT Championship": "NXT",
};

function shortChampionshipLine(line: string): string {
  return line
    .split(",")
    .map((part) => {
      const trimmed = part.trim();
      const suffix = trimmed.match(/\s*\((interim|inactive)\)\s*$/i);
      const base = suffix?.index != null ? trimmed.slice(0, suffix.index).trim() : trimmed;
      const short = MATCHUP_TITLE_SHORT[base] ?? base.replace(/\s+Championship$/i, "");
      return suffix ? `${short} ${suffix[0].trim()}` : short;
    })
    .filter(Boolean)
    .join(", ");
}

function formatBeltPts(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n * 100) / 100;
  return String(rounded);
}

function SlotPoints({ row }: { row: MatchupMobileRosterRow | undefined }) {
  if (!row?.wrestlerId) return <>—</>;
  const belt = row.monthlyPts;
  const event = row.eventPts;
  return (
    <>
      <span className="matchup-mobile-slot-pts__event">{event > 0 ? `+${formatPts(event)}` : "0"}</span>
      {(row.multiplierBonusPts ?? 0) > 0 ? (
        <span className="multiplier-bonus-pts" title="2x bonus points">
          +{formatPts(row.multiplierBonusPts ?? 0)}
        </span>
      ) : null}
      {belt > 0 ? <span className="matchup-mobile-slot-pts__belt">+{formatBeltPts(belt)} belt</span> : null}
    </>
  );
}

function SlotName({ row, leagueSlug }: { row: MatchupMobileRosterRow | undefined; leagueSlug: string }) {
  if (!row?.wrestlerId) {
    return <span className="matchup-mobile-slot-name matchup-mobile-slot-name--empty">—</span>;
  }
  const released = Boolean(row.releasedLabel);
  return (
    <Link
      href={`/wrestlers/${encodeURIComponent(row.wrestlerId)}?league=${encodeURIComponent(leagueSlug)}`}
      className={released ? "app-link matchup-mobile-slot-name matchup-mobile-slot-name--released" : "app-link matchup-mobile-slot-name"}
    >
      {row.name}
    </Link>
  );
}

function DroppedRule({ align }: { align: "left" | "right" }) {
  return (
    <div className={`matchup-dropped-rule matchup-dropped-rule--${align}`} role="separator">
      <span>Dropped</span>
    </div>
  );
}

function ReleaseMark({ label }: { label: string | null | undefined }) {
  const text = label?.trim();
  if (!text) return null;
  return (
    <span
      className="matchup-release-mark"
      title={`Released ${text}. Points shown are only from shows while they were on this roster.`}
    >
      R {text}
    </span>
  );
}

/** Per-slot row: left wrestler | slot pill | right wrestler (mirrored like fantasy matchup apps). */
export function MatchupMobileH2hLineup({
  maxSlots,
  rowsLeft,
  rowsRight,
  leagueSlug,
  wrestlerMeta,
  pickOwners = null,
  rosterOwners = null,
  multiplierUses = null,
  lockedMarksByOwner = null,
}: {
  maxSlots: number;
  rowsLeft: MatchupMobileRosterRow[];
  rowsRight: MatchupMobileRosterRow[];
  leagueSlug: string;
  wrestlerMeta: Record<string, { image_url?: string | null; brand?: string | null }>;
  pickOwners?: { left: string; right: string; viewerUserId: string } | null;
  rosterOwners?: { left: string; right: string } | null;
  multiplierUses?: Record<string, MultiplierWrestlerUse> | null;
  lockedMarksByOwner?: Record<string, Record<string, MultiplierLockedMark>> | null;
}) {
  return (
    <div className="matchup-mobile-lineup">
      {Array.from({ length: maxSlots }, (_, i) => {
        const left = rowsLeft[i];
        const right = rowsRight[i];
        const slot = i + 1;
        const showNote = Boolean(left?.txnLines?.length || right?.txnLines?.length);
        const showTitle = Boolean(left?.championTitles?.trim() || right?.championTitles?.trim());
        const leftDropStart = Boolean(left?.releasedLabel) && !rowsLeft[i - 1]?.releasedLabel;
        const rightDropStart = Boolean(right?.releasedLabel) && !rowsRight[i - 1]?.releasedLabel;
        const rowClass = [
          "matchup-mobile-slot-row",
          showTitle ? "matchup-mobile-slot-row--titled" : "",
          showNote ? "matchup-mobile-slot-row--noted" : "",
          leftDropStart || rightDropStart ? "matchup-mobile-slot-row--drop-start" : "",
        ]
          .filter(Boolean)
          .join(" ");
        return (
          <div key={slot} className={rowClass}>
            {leftDropStart ? <DroppedRule align="left" /> : null}
            {rightDropStart ? <DroppedRule align="right" /> : null}
            <div
              className={
                left?.releasedLabel
                  ? "matchup-mobile-slot-photo matchup-mobile-slot-photo--left matchup-mobile-slot-photo--released"
                  : "matchup-mobile-slot-photo matchup-mobile-slot-photo--left"
              }
            >
              <MatchupMobileWrestlerThumb
                imageUrl={left?.wrestlerId ? wrestlerMeta[left.wrestlerId]?.image_url : undefined}
                name={left?.name ?? "—"}
              />
            </div>
            <div className="matchup-mobile-slot-name-wrap matchup-mobile-slot-name-wrap--left">
              <SlotName row={left} leagueSlug={leagueSlug} />
              <ReleaseMark label={left?.releasedLabel} />
              {multiplierUses && left?.wrestlerId ? <MultiplierAvailability uses={multiplierUses[left.wrestlerId]} /> : null}
            </div>
            <div className="matchup-mobile-slot-brand-line matchup-mobile-slot-brand-line--left">
              {left?.wrestlerId ? wrestlerMeta[left.wrestlerId]?.brand?.trim() || "\u00a0" : "\u00a0"}
            </div>
            {showTitle ? (
              <div
                className="matchup-mobile-slot-title matchup-mobile-slot-title--left"
                title={left?.championTitles?.trim() || undefined}
              >
                {left?.championTitles?.trim() ? shortChampionshipLine(left.championTitles) : "\u00a0"}
              </div>
            ) : null}
            <div className="matchup-mobile-slot-pts matchup-mobile-slot-pts--left">
              {lockedMarksByOwner && rosterOwners && left?.wrestlerId ? (
                <MultiplierLockedMarks marks={lockedMarksByOwner[rosterOwners.left]?.[left.wrestlerId]} />
              ) : pickOwners && left?.wrestlerId ? (
                <MultiplierPickBox
                  wrestlerId={left.wrestlerId}
                  ownerId={pickOwners.left}
                  wrestlerName={left.name}
                  kind={pickOwners.left === pickOwners.viewerUserId ? "multiply" : "block"}
                />
              ) : null}
              <SlotPoints row={left} />
            </div>
            {showNote ? (
              <div className="matchup-mobile-slot-txn matchup-mobile-slot-txn--left">
                {left?.txnLines?.map((line, li) => (
                  <span key={li}>{line}</span>
                ))}
              </div>
            ) : null}
            <div className="matchup-mobile-slot-hub">
              <span className="matchup-mobile-slot-pill">{slot}</span>
            </div>
            <div className="matchup-mobile-slot-name-wrap matchup-mobile-slot-name-wrap--right">
              <SlotName row={right} leagueSlug={leagueSlug} />
              <ReleaseMark label={right?.releasedLabel} />
              {multiplierUses && right?.wrestlerId ? <MultiplierAvailability uses={multiplierUses[right.wrestlerId]} /> : null}
            </div>
            <div className="matchup-mobile-slot-brand-line matchup-mobile-slot-brand-line--right">
              {right?.wrestlerId ? wrestlerMeta[right.wrestlerId]?.brand?.trim() || "\u00a0" : "\u00a0"}
            </div>
            {showTitle ? (
              <div
                className="matchup-mobile-slot-title matchup-mobile-slot-title--right"
                title={right?.championTitles?.trim() || undefined}
              >
                {right?.championTitles?.trim() ? shortChampionshipLine(right.championTitles) : "\u00a0"}
              </div>
            ) : null}
            <div
              className={
                right?.releasedLabel
                  ? "matchup-mobile-slot-photo matchup-mobile-slot-photo--right matchup-mobile-slot-photo--released"
                  : "matchup-mobile-slot-photo matchup-mobile-slot-photo--right"
              }
            >
              <MatchupMobileWrestlerThumb
                imageUrl={right?.wrestlerId ? wrestlerMeta[right.wrestlerId]?.image_url : undefined}
                name={right?.name ?? "—"}
              />
            </div>
            <div className="matchup-mobile-slot-pts matchup-mobile-slot-pts--right">
              <SlotPoints row={right} />
              {lockedMarksByOwner && rosterOwners && right?.wrestlerId ? (
                <MultiplierLockedMarks marks={lockedMarksByOwner[rosterOwners.right]?.[right.wrestlerId]} />
              ) : pickOwners && right?.wrestlerId ? (
                <MultiplierPickBox
                  wrestlerId={right.wrestlerId}
                  ownerId={pickOwners.right}
                  wrestlerName={right.name}
                  kind={pickOwners.right === pickOwners.viewerUserId ? "multiply" : "block"}
                />
              ) : null}
            </div>
            {showNote ? (
              <div className="matchup-mobile-slot-txn matchup-mobile-slot-txn--right">
                {right?.txnLines?.map((line, li) => (
                  <span key={li}>{line}</span>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
