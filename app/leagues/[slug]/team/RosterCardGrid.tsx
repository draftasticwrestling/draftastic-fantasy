"use client";

import Image from "next/image";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { getWrestlerFullImageUrl } from "@/lib/wrestlerImages";
import { WrestlerCardLegend } from "@/app/wrestlers/WrestlerTableLegend";
import { SalaryCapDropChoice, type SalaryCapMoveRoom } from "@/app/wrestlers/SalaryCapDropChoice";
import { MultiplierPickBox, type MultiplierWrestlerUse } from "../matchups/MultiplierPickControls";
import { MultiplierAvailability } from "../matchups/MultiplierAvailability";
import { MultiplierLockedMarks, type MultiplierLockedMark } from "../matchups/MultiplierLockedMarks";

const SORT_OPTIONS = [
  { value: "rs", label: "R/S Points" },
  { value: "ple", label: "PLE Points" },
  { value: "belt", label: "Belt Points" },
  { value: "ppm", label: "PPM" },
  { value: "total", label: "Total Points" },
] as const;
type SortKey = (typeof SORT_OPTIONS)[number]["value"] | "value";

export type RosterCardWrestler = {
  id: string;
  name: string | null;
  brand?: string | null;
  acquiredAt?: string | null;
  rsPoints: number;
  plePoints: number;
  beltPoints: number;
  totalPoints: number;
  mw: number;
  championBeltImageUrl?: string | null;
  image_url?: string | null;
  full_body_image_url?: string | null;
  /** Salary cap tier ($5–$25) when league uses salary cap. */
  salaryCapCost?: number | null;
};

function uniqueImageUrls(urls: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of urls) {
    const u = String(raw ?? "").trim();
    if (!u || seen.has(u)) continue;
    seen.add(u);
    out.push(u);
  }
  return out;
}

/**
 * Full-body card art: try each candidate in order (DB URL, then `{slug}-full.png` convention), then headshot.
 * Avoids losing the storage convention when `full_body_image_url` is stale or wrong but the bucket file exists.
 */
function RosterCardWrestlerPhoto({
  fullBodyCandidates,
  headshotUrl,
}: {
  fullBodyCandidates: string[];
  headshotUrl?: string | null;
}) {
  const chain = useMemo(() => {
    const full = uniqueImageUrls(fullBodyCandidates);
    const hs = String(headshotUrl ?? "").trim();
    return hs ? [...full, hs] : full;
  }, [fullBodyCandidates, headshotUrl]);

  const [idx, setIdx] = useState(0);
  const [hidden, setHidden] = useState(false);

  const handleError = () => {
    if (idx + 1 < chain.length) setIdx((i) => i + 1);
    else setHidden(true);
  };

  const src = chain[idx];
  if (hidden || !src) return null;

  return (
    <Image
      key={`${idx}-${src}`}
      src={src}
      alt=""
      fill
      sizes="(max-width: 900px) 45vw, 320px"
      style={{ objectFit: "contain", display: "block" }}
      onError={handleError}
    />
  );
}

const RAW_OUTLINE = "#7a1515";
const RAW_GRADIENT = "linear-gradient(180deg, #4a0808 0%, #6b1010 50%, #8b2020 100%)";
const SMACKDOWN_OUTLINE = "#1a3a6c";
const SMACKDOWN_GRADIENT = "linear-gradient(180deg, #0a2244 0%, #152a52 50%, #1e3d6e 100%)";
const GOLD_FRAME = "linear-gradient(145deg, #d4af37 0%, #b8860b 30%, #8b6914 70%, #c9a227 100%)";
const SILVER_FRAME = "linear-gradient(145deg, #a0a0a0 0%, #606060 30%, #404040 70%, #808080 100%)";

type Props = {
  wrestlers: RosterCardWrestler[];
  leagueSlug: string;
  /** User whose roster this is (owner of these cards) */
  teamUserId: string;
  /** Currently logged-in user viewing the page */
  viewerUserId?: string;
  /** Show Drop action on cards (only for own team) */
  showDrop?: boolean;
  /** Show Trade action on cards */
  showTrade?: boolean;
  /** Whether this page is the viewer's own team */
  isOwnTeam?: boolean;
  /** Wrestlers that can't be dropped while tied to an unfinished trade */
  tradeLockedWrestlerIds?: string[];
  /** Route card actions to mobile faction actions page */
  useFactionActionsPage?: boolean;
  /** Season cap and this week's move room. Salary-cap Drop asks before spending or releasing. */
  salaryCapMove?: SalaryCapMoveRoom | null;
  /** Multiplier league: 2x on your roster, Block on this week's opponent. */
  multiplierPick?: { kind: "multiply" | "block"; ownerId: string } | null;
  /** Remaining season multipliers and blocks for each wrestler. */
  multiplierUses?: Record<string, MultiplierWrestlerUse> | null;
  /** Locked this-week 2x / Block marks for this roster. */
  multiplierLockedMarks?: Record<string, MultiplierLockedMark> | null;
};

function WrestlerCard({
  w,
  leagueSlug,
  canDrop,
  canTrade,
  dropTradeLocked,
  onDropClick,
  onTradeClick,
  multiplierPick,
  multiplierUses,
  multiplierLockedMarks,
}: {
  w: RosterCardWrestler;
  leagueSlug: string;
  canDrop: boolean;
  canTrade: boolean;
  /** True when this wrestler is reserved for a pending / in-review trade */
  dropTradeLocked?: boolean;
  onDropClick?: () => void;
  onTradeClick?: () => void;
  multiplierPick?: { kind: "multiply" | "block"; ownerId: string } | null;
  multiplierUses?: Record<string, MultiplierWrestlerUse> | null;
  multiplierLockedMarks?: Record<string, MultiplierLockedMark> | null;
}) {
  const acquiredLabel = w.acquiredAt && /^\d{4}-\d{2}-\d{2}$/.test(w.acquiredAt)
    ? (() => {
        const [year, month, day] = w.acquiredAt.split("-");
        const mm = Number(month);
        const dd = Number(day);
        if (!Number.isFinite(mm) || !Number.isFinite(dd)) return null;
        return `${mm}/${dd}`;
      })()
    : null;
  const ppm = w.mw > 0 ? w.totalPoints / w.mw : 0;
  const profileHref = `/wrestlers/${encodeURIComponent(w.id)}?league=${encodeURIComponent(leagueSlug)}&from=team`;
  const fullBodyCandidates = uniqueImageUrls([
    (w.full_body_image_url ?? "").trim(),
    getWrestlerFullImageUrl(w.id),
  ]);
  const displayName = (w.name || w.id).toUpperCase();
  const brandLower = (w.brand ?? "").toLowerCase().trim();
  const isRaw = brandLower === "raw";
  const isSmackDown = brandLower === "smackdown" || brandLower === "sd";
  const hasBrand = isRaw || isSmackDown;
  const outlineColor = isRaw ? RAW_OUTLINE : isSmackDown ? SMACKDOWN_OUTLINE : "#333";
  const totalPointsBg = isRaw ? RAW_GRADIENT : isSmackDown ? SMACKDOWN_GRADIENT : undefined;
  const isChampion = Boolean(w.championBeltImageUrl);
  const imageFrameBg = isChampion ? GOLD_FRAME : SILVER_FRAME;
  const cardOutline = hasBrand ? `0 4px 20px rgba(0,0,0,0.2), 0 0 0 2px ${outlineColor}` : "0 4px 20px rgba(0,0,0,0.2), 0 0 0 1px rgba(0,0,0,0.08)";

  return (
    <Link
      href={profileHref}
      className="roster-card-link"
      style={{
        display: "block",
        textDecoration: "none",
        color: "inherit",
        borderRadius: 12,
        overflow: "hidden",
        boxShadow: cardOutline,
        background: "linear-gradient(180deg, #2a2a2a 0%, #1a1a1a 100%)",
        transition: "transform 0.15s ease, box-shadow 0.15s ease",
      }}
    >
      {canDrop || canTrade ? (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "flex-end",
            gap: 4,
            padding: "8px 10px",
            background: "#0d0d0d",
            borderBottom: "2px solid #c00",
          }}
        >
          {canTrade && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onTradeClick?.();
              }}
              style={{
                padding: "2px 6px",
                fontSize: 10,
                fontWeight: 700,
                borderRadius: 999,
                border: "1px solid #0f4b8f",
                background: "linear-gradient(135deg, #173963 0%, #0f2844 100%)",
                color: "#fff",
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              Trade
            </button>
          )}
          {canDrop && !dropTradeLocked && (
            <button
              type="button"
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onDropClick?.();
              }}
              style={{
                padding: "2px 6px",
                fontSize: 10,
                fontWeight: 700,
                borderRadius: 999,
                border: "1px solid #7f1b12",
                background: "linear-gradient(135deg, #5b1410 0%, #3a0907 100%)",
                color: "#fff",
                cursor: "pointer",
                whiteSpace: "nowrap",
              }}
            >
              Drop
            </button>
          )}
          {canDrop && dropTradeLocked && (
            <span
              title="In a pending trade or reserved as your drop for an accepted trade. Cancel or complete the trade first."
              style={{
                padding: "2px 6px",
                fontSize: 9,
                fontWeight: 700,
                borderRadius: 999,
                border: "1px solid #92400e",
                background: "linear-gradient(135deg, #78350f 0%, #451a03 100%)",
                color: "#fde68a",
                whiteSpace: "nowrap",
                cursor: "help",
              }}
            >
              Trade hold
            </span>
          )}
        </div>
      ) : null}

      {/* Image area with metallic frame */}
      <div
        style={{
          position: "relative",
          padding: "10px 12px 8px",
          background: "linear-gradient(180deg, #1a1a1a 0%, #0d0d0d 100%)",
        }}
      >
        <div
          style={{
            position: "relative",
            borderRadius: 6,
            overflow: "hidden",
            background: imageFrameBg,
            padding: 6,
            boxShadow: isChampion
              ? "inset 0 2px 4px rgba(255,255,255,0.35), inset 0 -2px 4px rgba(0,0,0,0.3), 0 2px 8px rgba(0,0,0,0.3)"
              : "inset 0 2px 4px rgba(255,255,255,0.15), inset 0 -2px 4px rgba(0,0,0,0.4), 0 2px 8px rgba(0,0,0,0.3)",
          }}
        >
          <div
            style={{
              position: "relative",
              width: "100%",
              height: 220,
              background: "#1a1a1a",
              borderRadius: 4,
              overflow: "hidden",
            }}
          >
            <RosterCardWrestlerPhoto
              key={w.id}
              fullBodyCandidates={fullBodyCandidates}
              headshotUrl={w.image_url}
            />
            {w.salaryCapCost != null ? (
              <span
                title="Salary cap value"
                style={{
                  position: "absolute",
                  top: 6,
                  left: 6,
                  zIndex: 2,
                  fontSize: 13,
                  fontWeight: 800,
                  color: "#bbf7d0",
                  background: "rgba(22, 101, 52, 0.92)",
                  border: "1px solid rgba(74, 222, 128, 0.55)",
                  borderRadius: 6,
                  padding: "3px 8px",
                  lineHeight: 1.2,
                  boxShadow: "0 2px 6px rgba(0,0,0,0.45)",
                  pointerEvents: "none",
                }}
              >
                ${w.salaryCapCost}
              </span>
            ) : null}
            {w.championBeltImageUrl && (
              <div
                style={{
                  position: "absolute",
                  left: "50%",
                  top: "50%",
                  transform: "translate(-50%, -50%)",
                  width: "75%",
                  maxWidth: 140,
                  zIndex: 1,
                  pointerEvents: "none",
                }}
              >
                <Image
                  src={w.championBeltImageUrl}
                  alt=""
                  width={140}
                  height={48}
                  sizes="140px"
                  aria-hidden
                  style={{
                    width: "100%",
                    height: "auto",
                    display: "block",
                    objectFit: "contain",
                  }}
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Name banner: black with red stripe (WWE-style) */}
      <div
        style={{
          display: "flex",
          alignItems: "flex-start",
          padding: "6px 10px 8px",
          background: "#0d0d0d",
          borderTop: "2px solid #c00",
        }}
      >
        <div
          style={{
            flex: 1,
            minWidth: 0,
            padding: "6px 10px",
            background: "#1a1a1a",
            borderLeft: "3px solid #c00",
            borderRight: "2px solid #333",
          }}
        >
          <span
            style={{
              display: "block",
              fontSize: 13,
              fontWeight: 800,
              color: "#fff",
              letterSpacing: 1,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {displayName}
          </span>
          {multiplierUses ? (
            <span style={{ display: "block", marginTop: 4 }}>
              <MultiplierAvailability uses={multiplierUses[w.id]} tone="onDark" />
            </span>
          ) : null}
          {multiplierLockedMarks?.[w.id] ? (
            <span style={{ display: "inline-flex", marginTop: 6 }}>
              <MultiplierLockedMarks marks={multiplierLockedMarks[w.id]} tone="onDark" />
            </span>
          ) : multiplierPick ? (
            <span
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              style={{ display: "inline-flex", marginTop: 6 }}
            >
              <MultiplierPickBox
                wrestlerId={w.id}
                ownerId={multiplierPick.ownerId}
                wrestlerName={w.name ?? w.id}
                kind={multiplierPick.kind}
              />
            </span>
          ) : null}
        </div>
        {acquiredLabel && (
          <span
            style={{
              marginLeft: 8,
              fontSize: 11,
              fontWeight: 800,
              color: "#e11d48",
              letterSpacing: 0.4,
              whiteSpace: "nowrap",
              paddingTop: 6,
            }}
          >
            ACQ {acquiredLabel}
          </span>
        )}
      </div>

      {/* Stats grid */}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "1fr 1fr 1fr 1fr",
          gap: 0,
          borderTop: "1px solid #333",
          background: "#f0f2f5",
        }}
      >
        <div style={{ padding: "8px 6px", textAlign: "center", borderRight: "1px solid #ddd", borderBottom: "1px solid #ddd" }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "#555", marginBottom: 2 }}>R/S</div>
          <div style={{ fontSize: 14, fontWeight: 700, color: "#1a1a1a" }}>{w.rsPoints}</div>
        </div>
        <div style={{ padding: "8px 6px", textAlign: "center", borderRight: "1px solid #ddd", borderBottom: "1px solid #ddd" }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "#555", marginBottom: 2 }}>PLE</div>
          <div style={{ fontSize: 14, fontWeight: 700, color: "#1a1a1a" }}>{w.plePoints}</div>
        </div>
        <div style={{ padding: "8px 6px", textAlign: "center", borderRight: "1px solid #ddd", borderBottom: "1px solid #ddd" }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "#555", marginBottom: 2 }}>BELT</div>
          <div style={{ fontSize: 14, fontWeight: 700, color: "#1a1a1a" }}>{w.beltPoints}</div>
        </div>
        <div style={{ padding: "8px 6px", textAlign: "center", borderBottom: "1px solid #ddd" }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "#555", marginBottom: 2 }}>PPM</div>
          <div style={{ fontSize: 14, fontWeight: 700, color: "#1a1a1a" }}>{ppm > 0 ? ppm.toFixed(1) : "—"}</div>
        </div>
      </div>
      <div
        style={{
          padding: "10px 12px",
          background: hasBrand ? totalPointsBg : "#1a1a1a",
          borderTop: hasBrand ? `2px solid ${outlineColor}` : "2px solid #333",
          textAlign: "center",
        }}
      >
        <div style={{ fontSize: 10, fontWeight: 700, color: hasBrand ? "rgba(255,255,255,0.9)" : "#999", marginBottom: 4 }}>TOTAL POINTS</div>
        <div style={{ fontSize: 22, fontWeight: 800, color: "#fff" }}>{w.totalPoints}</div>
      </div>
    </Link>
  );
}

function getSortValue(w: RosterCardWrestler, key: SortKey): number {
  switch (key) {
    case "rs":
      return w.rsPoints;
    case "ple":
      return w.plePoints;
    case "belt":
      return w.beltPoints;
    case "ppm":
      return w.mw > 0 ? w.totalPoints / w.mw : 0;
    case "total":
      return w.totalPoints;
    case "value":
      return w.salaryCapCost ?? 0;
    default:
      return 0;
  }
}

export function RosterCardGrid({
  wrestlers,
  leagueSlug,
  teamUserId,
  viewerUserId,
  showDrop = false,
  showTrade = false,
  isOwnTeam = false,
  tradeLockedWrestlerIds,
  useFactionActionsPage = false,
  salaryCapMove = null,
  multiplierPick = null,
  multiplierUses = null,
  multiplierLockedMarks = null,
}: Props) {
  const router = useRouter();
  const [sortBy, setSortBy] = useState<SortKey>("total");
  const [dropChoice, setDropChoice] = useState<{ id: string; name: string; cost: number } | null>(null);
  const [sortDesc, setSortDesc] = useState(true);
  const tradeLockedSet = useMemo(
    () => new Set((tradeLockedWrestlerIds ?? []).map((id) => String(id).trim()).filter(Boolean)),
    [tradeLockedWrestlerIds]
  );

  const showSalaryCapCost = wrestlers.some((w) => w.salaryCapCost != null);
  const sortOptions = useMemo(
    () =>
      showSalaryCapCost
        ? ([...SORT_OPTIONS, { value: "value" as const, label: "Value" }] as const)
        : SORT_OPTIONS,
    [showSalaryCapCost]
  );

  const sortedWrestlers = useMemo(() => {
    const list = [...wrestlers];
    list.sort((a, b) => {
      const va = getSortValue(a, sortBy);
      const vb = getSortValue(b, sortBy);
      if (va !== vb) return sortDesc ? vb - va : va - vb;
      return (a.name ?? a.id).localeCompare(b.name ?? b.id);
    });
    return list;
  }, [wrestlers, sortBy, sortDesc]);

  function handleDrop(w: RosterCardWrestler) {
    if (!showDrop) return;
    if (tradeLockedSet.has(w.id)) {
      window.alert(
        "This wrestler is tied to a pending trade or reserved as your roster cut for a trade you accepted. Cancel or complete that trade before dropping them."
      );
      return;
    }
    if (showSalaryCapCost) {
      const cost = w.salaryCapCost;
      if (salaryCapMove && cost != null) {
        setDropChoice({ id: w.id, name: w.name ?? w.id, cost });
        return;
      }
      router.push(
        `/leagues/${encodeURIComponent(leagueSlug)}/wrestlers/free-agents?spendDrop=${encodeURIComponent(w.id)}`
      );
      return;
    }
    const name = w.name ?? w.id;
    if (typeof window !== "undefined") {
      const ok = window.confirm(`Request to drop ${name} from your roster? This will open the release form.`);
      if (!ok) return;
    }
    const url = useFactionActionsPage && isOwnTeam
      ? `/leagues/${encodeURIComponent(leagueSlug)}/faction-actions?dropWrestlerId=${encodeURIComponent(w.id)}#request-release`
      : `/leagues/${encodeURIComponent(leagueSlug)}/team/${encodeURIComponent(
          teamUserId,
        )}?dropWrestlerId=${encodeURIComponent(w.id)}#request-release`;
    router.push(url);
  }

  function handleTrade(_w: RosterCardWrestler) {
    if (!showTrade) return;
    const url = isOwnTeam
      ? `/leagues/${encodeURIComponent(leagueSlug)}/team?proposeTrade=1`
      : `/leagues/${encodeURIComponent(leagueSlug)}/team?proposeTradeTo=${encodeURIComponent(teamUserId)}`;
    router.push(url);
  }

  return (
    <>
      <style>{`
        a.roster-card-link:hover {
          transform: translateY(-6px);
          box-shadow: 0 12px 28px rgba(0,0,0,0.25), 0 0 0 1px rgba(0,0,0,0.08);
        }
      `}</style>
      <div style={{ marginBottom: 16, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <label style={{ fontSize: 14, color: "#666", fontWeight: 600 }}>
          Sort by:
        </label>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as SortKey)}
          style={{
            padding: "6px 10px",
            fontSize: 14,
            borderRadius: 6,
            border: "1px solid #444",
            background: "#1a1a1a",
            color: "#fff",
            minWidth: 140,
          }}
        >
          {sortOptions.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setSortDesc((d) => !d)}
          style={{
            padding: "6px 10px",
            fontSize: 13,
            fontWeight: 600,
            borderRadius: 6,
            border: "1px solid #444",
            background: "#2a2a2a",
            color: "#fff",
            cursor: "pointer",
          }}
        >
          {sortDesc ? "High → Low" : "Low → High"}
        </button>
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fill, minmax(200px, 1fr))",
          gap: 24,
        }}
      >
        {sortedWrestlers.map((w) => (
          <WrestlerCard
            key={w.id}
            w={w}
            leagueSlug={leagueSlug}
            canDrop={showDrop}
            canTrade={showTrade}
            dropTradeLocked={tradeLockedSet.has(w.id)}
            onDropClick={() => handleDrop(w)}
            onTradeClick={() => handleTrade(w)}
            multiplierPick={multiplierPick}
            multiplierUses={multiplierUses}
            multiplierLockedMarks={multiplierLockedMarks}
          />
        ))}
      </div>
      <WrestlerCardLegend />
      {dropChoice && salaryCapMove ? (
        <SalaryCapDropChoice
          leagueSlug={leagueSlug}
          wrestler={dropChoice}
          room={salaryCapMove}
          onClose={() => setDropChoice(null)}
        />
      ) : null}
    </>
  );
}
