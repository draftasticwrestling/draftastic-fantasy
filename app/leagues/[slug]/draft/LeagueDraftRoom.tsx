"use client";

import { useEffect, useState, useMemo, useActionState, useRef } from "react";
import { useRouter } from "next/navigation";
import WrestlerHeadshotImage from "@/app/components/WrestlerHeadshotImage";
import { getPointsForWrestler } from "@/lib/scoring/aggregateWrestlerPoints.js";
import { normalizeWrestlerName } from "@/lib/scoring/parsers/participantParser.js";
import { expireLiveDraftClockAction, makeDraftPickWithStateAction } from "./actions";
import { reportSiteIssue } from "@/app/components/siteIssueReport";
import { DraftTimer } from "./DraftTimer";
import { passesGenderFilter } from "@/lib/wrestlerGenderFilter";
import { factionDisplayName } from "@/lib/factionName";
import { createClient } from "@/lib/supabase/client";

const RATING_WEIGHT = 1.5;
const BRAND_STYLES: Record<string, { showBg: string; label: string }> = {
  Raw: { showBg: "#6B0F2A", label: "RAW" },
  SmackDown: { showBg: "#071A4A", label: "SD" },
  NXT: { showBg: "#1a1a1a", label: "NXT" },
  AAA: { showBg: "#2d2d2d", label: "AAA" },
  "Front Office": { showBg: "#3a3a3a", label: "FRONT OFFICE" },
  "Celebrity Guests": { showBg: "#2d2d2d", label: "CELEBRITY" },
  Alumni: { showBg: "#2d2d2d", label: "ALUMNI" },
  Unassigned: { showBg: "#4c4c4c", label: "UNASSIGNED" },
  Other: { showBg: "#2d2d2d", label: "OTHER" },
};

function rosterCategory(brand: string | null | undefined): string {
  if (!brand?.trim()) return "Unassigned";
  const lower = brand.trim().toLowerCase();
  if (lower === "raw") return "Raw";
  if (lower === "smackdown" || lower === "smack down") return "SmackDown";
  if (lower === "nxt" || lower.includes("nxt")) return "NXT";
  if (lower === "celebrity guests" || lower === "celebrity" || lower === "celebrity guest") return "Celebrity Guests";
  if (lower === "alumni") return "Alumni";
  if (lower === "managers" || lower === "manager" || lower === "gm" || lower === "gms" || lower === "head of creative" || lower === "announcers" || lower === "announcer") return "Front Office";
  if (lower === "aaa") return "AAA";
  return "Other";
}

function normalizeGender(g: string | null | undefined): string {
  if (!g) return "—";
  const lower = String(g).toLowerCase();
  if (lower === "male" || lower === "m") return "M";
  if (lower === "female" || lower === "f") return "F";
  return "—";
}

function calculateAge(dob: string | null | undefined): number | null {
  if (!dob?.trim()) return null;
  const date = new Date(dob);
  if (Number.isNaN(date.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - date.getFullYear();
  const m = today.getMonth() - date.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < date.getDate())) age--;
  return age >= 0 ? age : null;
}

export type DraftRoomWrestler = {
  id: string;
  name: string | null;
  gender: string | null;
  brand: string | null;
  dob?: string | null;
  image_url?: string | null;
  rating_2k26?: number | null;
  rating_2k25?: number | null;
};

type PointsBySlug = Record<string, { rsPoints: number; plePoints: number; beltPoints: number }>;

/** Points period for ranking/filtering (matches League Leaders). */
export type PointsPeriod = "sinceStart" | "2025" | "2026" | "allTime" | "ninetyDay" | "lastSeason";

const POINTS_PERIOD_OPTIONS: { value: PointsPeriod; label: string }[] = [
  { value: "allTime", label: "All-time points" },
  { value: "ninetyDay", label: "Last 90 days" },
  { value: "lastSeason", label: "Last season" },
  { value: "2026", label: "2026 points" },
  { value: "2025", label: "2025 points" },
  { value: "sinceStart", label: "Since league start" },
];

const ROSTER_CATEGORIES = [
  { value: "Raw", label: "Raw" },
  { value: "SmackDown", label: "SmackDown" },
  { value: "NXT", label: "NXT" },
  { value: "AAA", label: "AAA" },
  { value: "Front Office", label: "Front Office" },
  { value: "Celebrity Guests", label: "Celebrity Guests" },
  { value: "Alumni", label: "Alumni" },
  { value: "Unassigned", label: "Unassigned" },
  { value: "Other", label: "Other" },
] as const;

function normalizeRoster(brand: string | null | undefined): string {
  if (!brand?.trim()) return "Unassigned";
  const lower = brand.trim().toLowerCase();
  if (lower === "raw") return "Raw";
  if (lower === "smackdown" || lower === "smack down") return "SmackDown";
  if (lower === "nxt" || lower.includes("nxt")) return "NXT";
  if (lower === "aaa") return "AAA";
  if (lower === "celebrity guests" || lower === "celebrity" || lower === "celebrity guest") return "Celebrity Guests";
  if (lower === "alumni") return "Alumni";
  if (lower === "managers" || lower === "manager" || lower === "gm" || lower === "gms" || lower === "head of creative" || lower === "announcers" || lower === "announcer") return "Front Office";
  return "Other";
}

export type WrestlerPoolDiagnostic = {
  source: "user" | "admin" | "none";
  userRawCount: number;
  userError: string | null;
  adminUsed: boolean;
  adminRawCount: number | null;
  adminError: string | null;
  filteredCount: number;
  hasServiceRole: boolean;
} | null;

type Props = {
  /** Non-site-admin viewers: autopick conflict hint points at site admin, not GM restart. */
  siteAdminRecoveryHintForAutopickConflict?: boolean;
  /** When set, auto-pick failed (e.g. missing service role key); show so user knows why draft is stuck. */
  autopickError?: string | null;
  order: { overall_pick: number; user_id: string }[];
  picksHistory: { overall_pick: number; user_id: string; wrestler_id: string; wrestler_name: string | null }[];
  members: { user_id: string; display_name?: string | null; team_name?: string | null }[];
  wrestlers: DraftRoomWrestler[];
  wrestlerPoolDiagnostic?: WrestlerPoolDiagnostic;
  pointsBySlug: PointsBySlug;
  points2025BySlug: PointsBySlug;
  points2026BySlug: PointsBySlug;
  pointsAllTimeBySlug: PointsBySlug;
  pointsNinetyDayBySlug: PointsBySlug;
  pointsLastSeasonBySlug: PointsBySlug;
  draftedIds: string[];
  /** Roster entries from league_rosters (same source as draftedIds). When set, used to show who picked which wrestler so display stays in sync. */
  rosterEntriesByUser?: Record<string, { wrestler_id: string }[]>;
  currentPickSlot: number | null;
  totalPicks: number;
  draftStatus: string;
  currentPickerUserId: string | null;
  isCurrentPicker: boolean;
  leagueSlug: string;
  draftCurrentPickStartedAt: string | null;
  /** For autopick use 5; for live use league time_per_pick_seconds so timer matches server. */
  timePerPickSeconds?: number;
  /** When true (e.g. autopick), show the countdown timer to everyone, not just the current picker. */
  showTimerForAll?: boolean;
  /** Leagues with `include_nxt`: start with Raw, SmackDown, and NXT in the Include roster filters. */
  defaultIncludeNxtInPool?: boolean;
  /** Private live drafts: apply new picks from the database without reloading the page. */
  liveSync?: boolean;
  leagueId?: string;
  viewerUserId?: string | null;
  viewerIsCommissioner?: boolean;
};

export function LeagueDraftRoom({
  siteAdminRecoveryHintForAutopickConflict = false,
  autopickError = null,
  order,
  picksHistory,
  members,
  wrestlers,
  wrestlerPoolDiagnostic = null,
  pointsBySlug,
  points2025BySlug,
  points2026BySlug,
  pointsAllTimeBySlug,
  pointsNinetyDayBySlug,
  pointsLastSeasonBySlug,
  draftedIds,
  rosterEntriesByUser,
  currentPickSlot,
  totalPicks,
  draftStatus,
  currentPickerUserId,
  isCurrentPicker,
  leagueSlug,
  draftCurrentPickStartedAt,
  timePerPickSeconds = 120,
  showTimerForAll = false,
  defaultIncludeNxtInPool = false,
  liveSync = false,
  leagueId,
  viewerUserId = null,
  viewerIsCommissioner = false,
}: Props) {
  const [state, formAction] = useActionState(makeDraftPickWithStateAction, { error: undefined });
  const router = useRouter();
  const refreshedPickAt = useRef<number | null>(null);
  useEffect(() => {
    if (!state?.error) return;
    reportSiteIssue({ kind: "draft_stalled", section: "Live pick", message: state.error });
  }, [state?.error]);
  useEffect(() => {
    if (!state?.ok || state.at == null || refreshedPickAt.current === state.at) return;
    refreshedPickAt.current = state.at;
    router.refresh();
  }, [state, router]);
  const [tableSort, setTableSort] = useState<"rank" | "name" | "total">("rank");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [pointsPeriod, setPointsPeriod] = useState<PointsPeriod>("allTime");
  const [includedRosters, setIncludedRosters] = useState<Set<string>>(() => {
    const s = new Set<string>(["Raw", "SmackDown"]);
    if (defaultIncludeNxtInPool) s.add("NXT");
    return s;
  });
  const [includeMale, setIncludeMale] = useState(true);
  const [includeFemale, setIncludeFemale] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [syncedPicks, setSyncedPicks] = useState(picksHistory);
  const [syncedDraftedIds, setSyncedDraftedIds] = useState(draftedIds);
  const [syncedSlot, setSyncedSlot] = useState(currentPickSlot);
  const [syncedPickerId, setSyncedPickerId] = useState(currentPickerUserId);
  const [syncedStartedAt, setSyncedStartedAt] = useState(draftCurrentPickStartedAt);
  const [syncedStatus, setSyncedStatus] = useState(draftStatus);

  const serverPickKey = picksHistory.map((pick) => `${pick.overall_pick}:${pick.wrestler_id}`).join("|");
  useEffect(() => {
    setSyncedPicks(picksHistory);
    setSyncedDraftedIds(draftedIds);
    setSyncedSlot(currentPickSlot);
    setSyncedPickerId(currentPickerUserId);
    setSyncedStartedAt(draftCurrentPickStartedAt);
    setSyncedStatus(draftStatus);
  }, [serverPickKey, currentPickSlot, currentPickerUserId, draftCurrentPickStartedAt, draftStatus, picksHistory, draftedIds]);

  useEffect(() => {
    if (!liveSync || !leagueId) return;
    const supabase = createClient();
    const channel = supabase
      .channel(`league-draft-picks-${leagueId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "league_draft_picks", filter: `league_id=eq.${leagueId}` },
        (payload) => {
          const row = payload.new as {
            overall_pick?: number;
            user_id?: string;
            wrestler_id?: string;
            picked_at?: string;
          };
          if (row.overall_pick == null || !row.user_id || !row.wrestler_id) return;
          const wrestlerId = row.wrestler_id;
          const overallPick = row.overall_pick;
          const userId = row.user_id;
          setSyncedPicks((current) => {
            if (current.some((pick) => pick.overall_pick === overallPick)) return current;
            const name = wrestlers.find((wrestler) => wrestler.id === wrestlerId)?.name ?? null;
            return [
              ...current,
              { overall_pick: overallPick, user_id: userId, wrestler_id: wrestlerId, wrestler_name: name },
            ].sort((a, b) => a.overall_pick - b.overall_pick);
          });
          setSyncedDraftedIds((current) => (current.includes(wrestlerId) ? current : [...current, wrestlerId]));
          const nextSlot = overallPick + 1;
          const next = order.find((seat) => seat.overall_pick === nextSlot);
          if (!next || nextSlot > totalPicks) {
            setSyncedStatus("completed");
            setSyncedSlot(null);
            setSyncedPickerId(null);
            return;
          }
          setSyncedSlot(nextSlot);
          setSyncedPickerId(next.user_id);
          setSyncedStartedAt(row.picked_at ?? new Date().toISOString());
        }
      )
      .subscribe();
    return () => {
      void supabase.removeChannel(channel);
    };
  }, [leagueId, liveSync, order, totalPicks, wrestlers]);

  const boardPicks = liveSync ? syncedPicks : picksHistory;
  const boardDraftedIds = liveSync ? syncedDraftedIds : draftedIds;
  const boardSlot = liveSync ? syncedSlot : currentPickSlot;
  const boardPickerId = liveSync ? syncedPickerId : currentPickerUserId;
  const boardStartedAt = liveSync ? syncedStartedAt : draftCurrentPickStartedAt;
  const boardStatus = liveSync ? syncedStatus : draftStatus;
  const boardIsCurrentPicker = liveSync
    ? Boolean(viewerUserId && boardPickerId && (boardPickerId === viewerUserId || viewerIsCommissioner))
    : isCurrentPicker;

  const [clockError, setClockError] = useState<string | null>(null);
  const expireLock = useRef(false);
  const liveClockRef = useRef({
    liveSync,
    leagueSlug,
    viewerUserId,
    pickerId: boardPickerId,
    seconds: timePerPickSeconds,
  });
  liveClockRef.current = {
    liveSync,
    leagueSlug,
    viewerUserId,
    pickerId: boardPickerId,
    seconds: timePerPickSeconds,
  };

  const expireLiveClock = (attempt: number) => {
    const ctx = liveClockRef.current;
    if (!ctx.liveSync || expireLock.current) return;
    expireLock.current = true;
    const mine = ctx.viewerUserId != null && ctx.viewerUserId === ctx.pickerId;
    if (attempt === 0 && !mine) {
      expireLock.current = false;
      window.setTimeout(() => expireLiveClock(1), 1200);
      return;
    }
    void expireLiveDraftClockAction(ctx.leagueSlug).then((result) => {
      const remaining = result.secondsRemaining ?? 0;
      if (!result.didAutoPick && remaining > 0) {
        const elapsed = Math.max(0, liveClockRef.current.seconds - remaining);
        setSyncedStartedAt(new Date(Date.now() - elapsed * 1000).toISOString());
        setClockError(null);
        expireLock.current = false;
        return;
      }
      if (result.didAutoPick && result.pick) {
        const wrestlerId = result.pick.wrestler_id;
        const overallPick = result.pick.overall_pick;
        const userId = result.pick.user_id;
        setSyncedPicks((current) => {
          if (current.some((pick) => pick.overall_pick === overallPick)) return current;
          const name = wrestlers.find((wrestler) => wrestler.id === wrestlerId)?.name ?? null;
          return [
            ...current,
            { overall_pick: overallPick, user_id: userId, wrestler_id: wrestlerId, wrestler_name: name },
          ].sort((a, b) => a.overall_pick - b.overall_pick);
        });
        setSyncedDraftedIds((current) => (current.includes(wrestlerId) ? current : [...current, wrestlerId]));
        if (result.draftStatus === "completed" || result.draftStatus === "ready_for_review" || result.nextSlot == null) {
          setSyncedStatus("completed");
          setSyncedSlot(null);
          setSyncedPickerId(null);
        } else {
          const next = order.find((seat) => seat.overall_pick === result.nextSlot);
          setSyncedSlot(result.nextSlot);
          setSyncedPickerId(next?.user_id ?? null);
          if (result.nextStartedAt) setSyncedStartedAt(result.nextStartedAt);
        }
        setClockError(null);
        expireLock.current = false;
        return;
      }
      if (result.retry && attempt < 3) {
        expireLock.current = false;
        window.setTimeout(() => expireLiveClock(attempt + 1), 2000);
        return;
      }
      setClockError(result.error ?? null);
      if (result.error) {
        reportSiteIssue({ kind: "draft_stalled", section: "Live pick", message: result.error });
      }
      expireLock.current = false;
    });
  };

  const memberByUserId = useMemo(
    () => Object.fromEntries(members.map((m) => [m.user_id, m])),
    [members]
  );
  const currentManagerName =
    boardPickerId != null
      ? factionDisplayName(memberByUserId[boardPickerId], "Unknown")
      : null;

  const available = useMemo(
    () => wrestlers.filter((w) => !boardDraftedIds.includes(w.id)),
    [wrestlers, boardDraftedIds]
  );

  const pointsMapForPeriod = useMemo(() => {
    if (pointsPeriod === "2025") return points2025BySlug;
    if (pointsPeriod === "2026") return points2026BySlug;
    if (pointsPeriod === "allTime") return pointsAllTimeBySlug;
    if (pointsPeriod === "ninetyDay") return pointsNinetyDayBySlug;
    if (pointsPeriod === "lastSeason") return pointsLastSeasonBySlug;
    return pointsBySlug;
  }, [pointsPeriod, pointsBySlug, points2025BySlug, points2026BySlug, pointsAllTimeBySlug, pointsNinetyDayBySlug, pointsLastSeasonBySlug]);

  const availableWithStats = useMemo(() => {
    const filtered = available
      .filter((w) => includedRosters.has(normalizeRoster(w.brand)))
      .filter((w) => passesGenderFilter(w, includeMale, includeFemale));
    return filtered
      .map((w) => {
        const pts = getPointsForWrestler(
          pointsMapForPeriod,
          w.id ?? "",
          w.name != null ? normalizeWrestlerName(w.name) : ""
        );
        const total = pts.rsPoints + pts.plePoints + pts.beltPoints;
        const rating = w.rating_2k26 ?? w.rating_2k25 ?? 0;
        const composite = total + rating * RATING_WEIGHT;
        return {
          wrestler: w,
          rs: pts.rsPoints,
          ple: pts.plePoints,
          belt: pts.beltPoints,
          total,
          composite,
        };
      })
      .sort((a, b) => b.composite - a.composite || (a.wrestler.name ?? "").localeCompare(b.wrestler.name ?? ""))
      .map((row, i) => ({ ...row, rank: i + 1 }));
  }, [available, pointsMapForPeriod, includedRosters, includeMale, includeFemale]);

  const sortedAvailable = useMemo(() => {
    const list = [...availableWithStats];
    const dir = sortDir === "asc" ? 1 : -1;
    list.sort((a, b) => {
      let out = 0;
      if (tableSort === "rank") out = a.rank - b.rank;
      else if (tableSort === "name")
        out = (a.wrestler.name ?? a.wrestler.id).localeCompare(b.wrestler.name ?? b.wrestler.id);
      else out = a.total - b.total;
      return out * dir;
    });
    return list;
  }, [availableWithStats, tableSort, sortDir]);

  const filteredBySearch = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return sortedAvailable;
    return sortedAvailable.filter((row) => {
      const name = (row.wrestler.name ?? row.wrestler.id ?? "").toLowerCase();
      return name.startsWith(q) || name.includes(q);
    });
  }, [sortedAvailable, searchQuery]);

  const handleSort = (col: "rank" | "name" | "total") => {
    if (tableSort === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setTableSort(col);
      setSortDir(col === "name" ? "asc" : "desc");
    }
  };

  const wrestlerIdToName = useMemo(
    () => Object.fromEntries(wrestlers.map((w) => [w.id, w.name ?? w.id])),
    [wrestlers]
  );
  const wrestlerIdToImage = useMemo(
    () => Object.fromEntries(wrestlers.map((w) => [w.id, w.image_url ?? null])),
    [wrestlers]
  );

  const rosterByUserId = useMemo(() => {
    // Prefer picksHistory for the roster panel so all teams show their drafted wrestlers
    // (league_rosters via rosterEntriesByUser may be RLS-limited to current user only).
    if (boardPicks.length > 0) {
      const byUser: Record<string, { wrestler_id: string; wrestler_name: string | null; overall_pick?: number }[]> = {};
      for (const p of boardPicks) {
        if (!byUser[p.user_id]) byUser[p.user_id] = [];
        byUser[p.user_id].push({
          wrestler_id: p.wrestler_id,
          wrestler_name: p.wrestler_name ?? wrestlerIdToName[p.wrestler_id] ?? p.wrestler_id,
          overall_pick: p.overall_pick,
        });
      }
      for (const u of Object.keys(byUser)) {
        byUser[u].sort((a, b) => (a.overall_pick ?? 0) - (b.overall_pick ?? 0));
      }
      return byUser;
    }
    if (rosterEntriesByUser && Object.keys(rosterEntriesByUser).length > 0) {
      const byUser: Record<string, { wrestler_id: string; wrestler_name: string | null }[]> = {};
      for (const [uid, entries] of Object.entries(rosterEntriesByUser)) {
        byUser[uid] = entries.map((e) => ({
          wrestler_id: e.wrestler_id,
          wrestler_name: wrestlerIdToName[e.wrestler_id] ?? e.wrestler_id,
        }));
      }
      return byUser;
    }
    return {};
  }, [boardPicks, rosterEntriesByUser, wrestlerIdToName]);

  const uniqueOrderUserIds = useMemo(() => {
    const seen = new Set<string>();
    return order.filter((o) => {
      if (seen.has(o.user_id)) return false;
      seen.add(o.user_id);
      return true;
    }).map((o) => o.user_id);
  }, [order]);

  const isComplete = boardStatus === "completed";

  const rostersPanel = (
    <div>
      <h3 style={{ fontSize: "1rem", marginBottom: 12 }}>Faction rosters</h3>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {uniqueOrderUserIds.map((userId) => {
          const member = memberByUserId[userId];
          const name = factionDisplayName(member, "Unknown");
          const picks = rosterByUserId[userId] ?? [];
          const isCurrent = boardPickerId === userId && !isComplete;
          return (
            <div
              key={userId}
              style={{
                padding: 12,
                background: isCurrent ? "var(--color-success-bg)" : "var(--color-bg-elevated)",
                borderRadius: "var(--radius)",
                border: `1px solid ${isCurrent ? "var(--color-success-muted)" : "var(--color-border)"}`,
              }}
            >
              <strong style={{ fontSize: 14 }}>{name}</strong>
              <ul style={{ margin: "8px 0 0", paddingLeft: 0, listStyle: "none", fontSize: 14, color: "var(--color-text-muted)" }}>
                {picks.map(({ wrestler_id, wrestler_name }) => {
                  const displayName = wrestler_name ?? wrestlerIdToName[wrestler_id] ?? wrestler_id;
                  const imageUrl = wrestlerIdToImage[wrestler_id];
                  return (
                    <li key={`${userId}-${wrestler_id}`} style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
                      <WrestlerHeadshotImage
                        src={imageUrl ?? null}
                        alt=""
                        width={24}
                        height={24}
                        sizes="24px"
                        style={{
                          width: 24,
                          height: 24,
                          objectFit: "cover",
                          borderRadius: "50%",
                          background: "var(--color-bg-input)",
                        }}
                      />
                      <span>{displayName}</span>
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      {autopickError && (
        <section
          style={{
            padding: 16,
            background: "var(--color-error-bg, #fef2f2)",
            borderRadius: "var(--radius)",
            border: "1px solid var(--color-error-muted, #fecaca)",
          }}
        >
          <p style={{ margin: 0, fontWeight: 600, color: "var(--color-red, #b91c1c)" }}>
            Auto-pick failed: {autopickError}{" "}
            {/duplicate key|unique constraint/i.test(autopickError) || /roster full/i.test(autopickError) ? (
              <>
                Refresh once—this often clears after concurrent picks settle. If it keeps happening,
                {siteAdminRecoveryHintForAutopickConflict ? (
                  <> ask a site admin to check the draft from the site admin panel.</>
                ) : (
                  <> use Restart draft (site admin tools) after checking rosters.</>
                )}
              </>
            ) : (
              <>
                Refresh the page to try again. If the problem continues, the GM may need to set SUPABASE_SERVICE_ROLE_KEY in Netlify.
              </>
            )}
          </p>
        </section>
      )}
      {!isComplete && boardSlot != null && (
        <section
          style={{
            padding: 16,
            background: "var(--color-success-bg)",
            borderRadius: "var(--radius)",
            border: "1px solid var(--color-success-muted)",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
          }}
        >
          <p style={{ margin: 0, fontWeight: 600, color: "var(--color-text)" }}>
            Pick {boardSlot} of {totalPicks} — <strong>{currentManagerName ?? "Unknown"}</strong> is on the clock
          </p>
          <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
            {boardStartedAt && (liveSync || boardIsCurrentPicker || showTimerForAll) && (
              <DraftTimer
                startedAt={boardStartedAt}
                leagueSlug={leagueSlug}
                secondsPerPick={timePerPickSeconds}
                onExpire={liveSync ? () => expireLiveClock(0) : undefined}
              />
            )}
            {liveSync && (
              <span style={{ fontSize: 13, color: "var(--color-text-muted)" }}>
                If the clock runs out, the pick comes from that manager&apos;s priority list, then the All-time Big Board.
              </span>
            )}
            {clockError && (
              <span style={{ fontSize: 13, color: "var(--color-red)" }}>{clockError}</span>
            )}
          </div>
        </section>
      )}

      {isComplete && (
        <p style={{ fontWeight: 600, color: "var(--color-success-muted)", marginBottom: 0 }}>
          Draft complete.
        </p>
      )}

      {isComplete ? (
        rostersPanel
      ) : (
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 }}>
        <div>
          <h3 style={{ fontSize: "1rem", marginBottom: 8 }}>Available wrestlers</h3>
          <div style={{ marginBottom: 12, display: "flex", flexWrap: "wrap", gap: 16, alignItems: "center" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <label htmlFor="draft-points-period" style={{ fontSize: 13, fontWeight: 600 }}>Points:</label>
              <select
                id="draft-points-period"
                value={pointsPeriod}
                onChange={(e) => setPointsPeriod(e.target.value as PointsPeriod)}
                style={{ fontSize: 13, padding: "4px 8px", borderRadius: "var(--radius)", border: "1px solid var(--color-border)" }}
                aria-label="Points period"
              >
                {POINTS_PERIOD_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>Include:</span>
              {ROSTER_CATEGORIES.map(({ value, label }) => (
                <label key={value} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={includedRosters.has(value)}
                    onChange={() => setIncludedRosters((prev) => {
                      const next = new Set(prev);
                      if (next.has(value)) next.delete(value);
                      else next.add(value);
                      return next;
                    })}
                    aria-label={`Include ${label}`}
                  />
                  <span>{label}</span>
                </label>
              ))}
              <button
                type="button"
                onClick={() => setIncludedRosters(new Set(ROSTER_CATEGORIES.map((c) => c.value)))}
                style={{ fontSize: 11, padding: "2px 6px", background: "var(--color-bg-elevated)", border: "1px solid var(--color-border)", borderRadius: "var(--radius)", cursor: "pointer" }}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => setIncludedRosters(new Set())}
                style={{ fontSize: 11, padding: "2px 6px", background: "var(--color-bg-elevated)", border: "1px solid var(--color-border)", borderRadius: "var(--radius)", cursor: "pointer" }}
              >
                None
              </button>
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 600 }}>Gender:</span>
              <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={includeMale}
                  onChange={() => setIncludeMale((v) => !v)}
                  aria-label="Include male wrestlers"
                />
                <span>Male</span>
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 12, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={includeFemale}
                  onChange={() => setIncludeFemale((v) => !v)}
                  aria-label="Include female wrestlers"
                />
                <span>Female</span>
              </label>
              <button
                type="button"
                onClick={() => {
                  setIncludeMale(true);
                  setIncludeFemale(true);
                }}
                style={{ fontSize: 11, padding: "2px 6px", background: "var(--color-bg-elevated)", border: "1px solid var(--color-border)", borderRadius: "var(--radius)", cursor: "pointer" }}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => {
                  setIncludeMale(false);
                  setIncludeFemale(false);
                }}
                style={{ fontSize: 11, padding: "2px 6px", background: "var(--color-bg-elevated)", border: "1px solid var(--color-border)", borderRadius: "var(--radius)", cursor: "pointer" }}
              >
                None
              </button>
            </div>
            <div style={{ marginBottom: 10 }}>
              <input
                type="search"
                placeholder="Search wrestler name…"
                aria-label="Search wrestler name"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  width: "100%",
                  maxWidth: 280,
                  padding: "8px 12px",
                  fontSize: 14,
                  border: "1px solid var(--color-border)",
                  borderRadius: "var(--radius)",
                  background: "var(--color-bg-input)",
                }}
              />
            </div>
          </div>
          <p style={{ fontSize: 12, color: "var(--color-text-muted)", marginBottom: 10 }}>
            Rank = Total + (2K × 1.5). Click column headers to sort. Only available (undrafted) wrestlers shown.
          </p>
          {state?.error && (
            <p style={{ marginBottom: 8, fontSize: 14, color: "#b91c1c" }}>{state.error}</p>
          )}
          <div
            style={{
              maxHeight: 420,
              overflow: "auto",
              border: "1px solid var(--color-border)",
              borderRadius: "var(--radius)",
            }}
          >
            {filteredBySearch.length === 0 ? (
              <div style={{ padding: 16, color: "var(--color-text-muted)", fontSize: 14 }}>
                {available.length > 0 && includedRosters.size === 0 ? (
                  <p style={{ margin: 0 }}>No rosters selected. Use the Include checkboxes above to show Raw, SmackDown, NXT, etc.</p>
                ) : available.length > 0 && !includeMale && !includeFemale ? (
                  <p style={{ margin: 0 }}>No genders selected. Check Male and/or Female above, or click Gender: All.</p>
                ) : wrestlers.length === 0 ? (
                  <>
                    <p style={{ margin: "0 0 12px", fontWeight: 600 }}>Wrestler pool could not be loaded.</p>
                    {wrestlerPoolDiagnostic ? (
                      <div style={{ marginTop: 8, padding: 12, background: "var(--color-bg-elevated)", borderRadius: "var(--radius)", border: "1px solid var(--color-border)", fontFamily: "monospace", fontSize: 12 }}>
                        <p style={{ margin: "0 0 8px" }}><strong>Diagnostic</strong></p>
                        <ul style={{ margin: 0, paddingLeft: 18 }}>
                          <li>Service role available: {wrestlerPoolDiagnostic.hasServiceRole ? "yes" : "no"}</li>
                          <li>Data source: {wrestlerPoolDiagnostic.source}</li>
                          {wrestlerPoolDiagnostic.adminUsed && (
                            <li>Admin query: {wrestlerPoolDiagnostic.adminRawCount ?? 0} rows{wrestlerPoolDiagnostic.adminError ? ` — error: ${wrestlerPoolDiagnostic.adminError}` : ""}</li>
                          )}
                          <li>User (session) query: {wrestlerPoolDiagnostic.userRawCount} rows{wrestlerPoolDiagnostic.userError ? ` — error: ${wrestlerPoolDiagnostic.userError}` : ""}</li>
                          <li>After draftable filter: {wrestlerPoolDiagnostic.filteredCount} wrestlers</li>
                        </ul>
                        {!wrestlerPoolDiagnostic.hasServiceRole && (
                          <p style={{ margin: "8px 0 0", color: "var(--color-red)" }}>Set SUPABASE_SERVICE_ROLE_KEY in Netlify (and redeploy) so the draft can load the wrestler pool.</p>
                        )}
                        {wrestlerPoolDiagnostic.filteredCount === 0 && wrestlerPoolDiagnostic.userRawCount > 0 && (
                          <p style={{ margin: "8px 0 0" }}>Rows returned but none passed the draftable filter (status/classification/brand).</p>
                        )}
                      </div>
                    ) : (
                      <p>Try refreshing the page.</p>
                    )}
                  </>
                ) : (
                  "None left"
                )}
              </div>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead style={{ position: "sticky", top: 0, background: "var(--color-bg-elevated)", zIndex: 1 }}>
                  <tr>
                    <th style={{ padding: "8px 6px", textAlign: "center", borderBottom: "1px solid var(--color-border)", width: 36 }}>Roster</th>
                    <th style={{ padding: "8px 6px", textAlign: "left", borderBottom: "1px solid var(--color-border)" }}>
                      <button type="button" onClick={() => handleSort("rank")} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 600, cursor: "pointer" }}>
                        Rank {tableSort === "rank" && (sortDir === "asc" ? "↑" : "↓")}
                      </button>
                    </th>
                    <th style={{ padding: "8px 6px", textAlign: "left", borderBottom: "1px solid var(--color-border)" }}>
                      <button type="button" onClick={() => handleSort("name")} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 600, cursor: "pointer" }}>
                        Name {tableSort === "name" && (sortDir === "asc" ? "↑" : "↓")}
                      </button>
                    </th>
                    <th style={{ padding: "8px 6px", textAlign: "center", borderBottom: "1px solid var(--color-border)" }}>Gender</th>
                    <th style={{ padding: "8px 6px", textAlign: "center", borderBottom: "1px solid var(--color-border)" }}>Age</th>
                    <th style={{ padding: "8px 6px", textAlign: "center", borderBottom: "1px solid var(--color-border)" }}>2K</th>
                    <th style={{ padding: "8px 6px", textAlign: "right", borderBottom: "1px solid var(--color-border)" }}>R/S</th>
                    <th style={{ padding: "8px 6px", textAlign: "right", borderBottom: "1px solid var(--color-border)" }}>PLE</th>
                    <th style={{ padding: "8px 6px", textAlign: "right", borderBottom: "1px solid var(--color-border)" }}>Belt</th>
                    <th style={{ padding: "8px 6px", textAlign: "right", borderBottom: "1px solid var(--color-border)" }}>
                      <button type="button" onClick={() => handleSort("total")} style={{ background: "none", border: "none", padding: 0, font: "inherit", fontWeight: 600, cursor: "pointer" }}>
                        Total {tableSort === "total" && (sortDir === "asc" ? "↑" : "↓")}
                      </button>
                    </th>
                    <th style={{ padding: "8px 6px", borderBottom: "1px solid var(--color-border)" }} />
                  </tr>
                </thead>
                <tbody>
                  {filteredBySearch.map(({ wrestler: w, rank, rs, ple, belt, total }) => {
                    const display2k = w.rating_2k26 ?? w.rating_2k25 ?? null;
                    const roster = rosterCategory(w.brand);
                    const brandStyle = BRAND_STYLES[roster] ?? BRAND_STYLES.Unassigned;
                    return (
                      <tr key={w.id} style={{ borderBottom: "1px solid var(--color-border)" }}>
                        <td
                          style={{
                            padding: 0,
                            verticalAlign: "middle",
                            textAlign: "center",
                            background: brandStyle.showBg,
                            width: 36,
                            minWidth: 36,
                          }}
                        >
                          <div
                            style={{
                              writingMode: "vertical-rl",
                              textOrientation: "mixed",
                              transform: "rotate(-180deg)",
                              height: 72,
                              display: "inline-flex",
                              alignItems: "center",
                              justifyContent: "center",
                              fontSize: 10,
                              fontWeight: 700,
                              letterSpacing: 0.5,
                              color: "#fff",
                            }}
                          >
                            {brandStyle.label}
                          </div>
                        </td>
                        <td style={{ padding: "6px", fontWeight: 600 }}>{rank}</td>
                        <td style={{ padding: "6px", whiteSpace: "nowrap" }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                            <WrestlerHeadshotImage
                              src={w.image_url ?? null}
                              alt=""
                              width={32}
                              height={32}
                              sizes="32px"
                              style={{
                                width: 32,
                                height: 32,
                                objectFit: "cover",
                                borderRadius: "50%",
                                background: "var(--color-bg-input)",
                              }}
                            />
                            <span>{w.name ?? w.id}</span>
                          </span>
                        </td>
                        <td style={{ padding: "6px", textAlign: "center" }}>{normalizeGender(w.gender)}</td>
                        <td style={{ padding: "6px", textAlign: "center", fontVariantNumeric: "tabular-nums" }}>{calculateAge(w.dob) ?? "—"}</td>
                        <td style={{ padding: "6px", textAlign: "center", fontVariantNumeric: "tabular-nums", color: "#c00", fontWeight: 700 }}>{display2k != null ? display2k : "—"}</td>
                        <td style={{ padding: "6px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{rs}</td>
                        <td style={{ padding: "6px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{ple}</td>
                        <td style={{ padding: "6px", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{belt}</td>
                        <td style={{ padding: "6px", textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>{total}</td>
                        <td style={{ padding: "6px" }}>
                          {boardIsCurrentPicker && !isComplete ? (
                            <form action={formAction} style={{ display: "inline" }}>
                              <input type="hidden" name="league_slug" value={leagueSlug} />
                              <input type="hidden" name="wrestler_id" value={w.id} />
                              <button
                                type="submit"
                                style={{
                                  padding: "4px 10px",
                                  fontSize: 12,
                                  fontWeight: 600,
                                  background: "var(--color-blue)",
                                  color: "var(--color-text-inverse)",
                                  border: "none",
                                  borderRadius: "var(--radius)",
                                  cursor: "pointer",
                                }}
                              >
                                Pick
                              </button>
                            </form>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>

        {rostersPanel}
      </div>
      )}
    </div>
  );
}
