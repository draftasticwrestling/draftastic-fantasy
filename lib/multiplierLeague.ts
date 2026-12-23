/**
 * Multiplier and block rules for Multiplier Test RTWM h2h only.
 * Season totals stay at normal value. Doubled points count only in that week's matchup score.
 * A locked block zeros that wrestler's event and title-hold points for the week.
 */

import { getAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getEventBroadcastStartMs } from "@/lib/eventBroadcastStart";
import { getSundayOfWeek } from "@/lib/fantasyWeekBounds";
import { EVENT_STATUSES_FOR_SCORING } from "@/lib/eventsScoring";
import { getScoringEvents } from "@/lib/scoringEvents";
import { aggregateWrestlerPoints } from "@/lib/scoring/aggregateWrestlerPoints.js";
import { addDaysYmd } from "@/lib/salaryCapMonthlyPricing";
import { getCivilYmdInPst } from "@/lib/pstCivilTime";

import {
  wrestlerCanBeBlocked,
  wrestlerCanBeMultiplied,
  type WrestlerSeasonUses,
} from "@/lib/multiplierLeagueRules";

export {
  MULTIPLIER_LEAGUE_SLUG,
  MULTIPLIER_SEASON_CAP,
  leagueUsesMultipliers,
  lockedPicksForSeasonCounts,
  multiplierAvailability,
  wrestlerCanBeBlocked,
  wrestlerCanBeMultiplied,
} from "@/lib/multiplierLeagueRules";
export type { WrestlerSeasonUses };

export type MultiplierPick = {
  user_id: string;
  week_start: string;
  multiplier_wrestler_id: string | null;
  block_wrestler_id: string | null;
  block_target_user_id: string | null;
  locked_at: string | null;
};

function adminOrThrow() {
  const admin = getAdminClient();
  if (!admin) throw new Error("SUPABASE_SERVICE_ROLE_KEY not set.");
  return admin;
}

const MULTIPLIER_PICK_SELECT =
  "user_id, week_start, multiplier_wrestler_id, block_wrestler_id, block_target_user_id, locked_at";

async function multiplierPicksClient() {
  return getAdminClient() ?? (await createClient());
}

export async function getMultiplierPicksForWeek(
  leagueId: string,
  weekStart: string
): Promise<MultiplierPick[]> {
  const week = weekStart.slice(0, 10);
  const admin = await multiplierPicksClient();
  const primary = await admin
    .from("league_multiplier_picks")
    .select(MULTIPLIER_PICK_SELECT)
    .eq("league_id", leagueId)
    .eq("week_start", week);
  if (!primary.error) return (primary.data ?? []) as MultiplierPick[];
  const userClient = await createClient();
  const fallback = await userClient
    .from("league_multiplier_picks")
    .select(MULTIPLIER_PICK_SELECT)
    .eq("league_id", leagueId)
    .eq("week_start", week);
  if (fallback.error) return [];
  return (fallback.data ?? []) as MultiplierPick[];
}

export async function getLockedMultiplierPicks(
  leagueId: string,
  throughWeekStart?: string
): Promise<MultiplierPick[]> {
  const admin = await multiplierPicksClient();
  let query = admin
    .from("league_multiplier_picks")
    .select(MULTIPLIER_PICK_SELECT)
    .eq("league_id", leagueId)
    .not("locked_at", "is", null);
  if (throughWeekStart) query = query.lte("week_start", throughWeekStart.slice(0, 10));
  const primary = await query;
  if (!primary.error) return (primary.data ?? []) as MultiplierPick[];
  const userClient = await createClient();
  let fallbackQuery = userClient
    .from("league_multiplier_picks")
    .select(MULTIPLIER_PICK_SELECT)
    .eq("league_id", leagueId)
    .not("locked_at", "is", null);
  if (throughWeekStart) fallbackQuery = fallbackQuery.lte("week_start", throughWeekStart.slice(0, 10));
  const fallback = await fallbackQuery;
  if (fallback.error) return [];
  return (fallback.data ?? []) as MultiplierPick[];
}

/** Season uses stay with the wrestler, including after a trade. */
export function seasonUsesByWrestler(picks: MultiplierPick[]): Record<string, WrestlerSeasonUses> {
  const out: Record<string, WrestlerSeasonUses> = {};
  const bump = (id: string | null, key: keyof WrestlerSeasonUses) => {
    if (!id) return;
    const row = out[id] ?? { multipliersUsed: 0, blocksUsed: 0 };
    row[key] += 1;
    out[id] = row;
  };
  const blocksByWeek = new Map<string, Set<string>>();
  for (const pick of picks) {
    if (!pick.locked_at) continue;
    bump(pick.multiplier_wrestler_id, "multipliersUsed");
    if (pick.block_wrestler_id) {
      const key = `${pick.week_start}:${pick.block_wrestler_id}`;
      const set = blocksByWeek.get(key) ?? new Set<string>();
      set.add(pick.user_id);
      blocksByWeek.set(key, set);
    }
  }
  for (const key of blocksByWeek.keys()) {
    const wrestlerId = key.slice(key.indexOf(":") + 1);
    bump(wrestlerId, "blocksUsed");
  }
  return out;
}

export async function weekRawLockMs(weekStart: string, weekEnd: string): Promise<number | null> {
  const supabase = getAdminClient() ?? (await createClient());
  const { data } = await supabase
    .from("events")
    .select("id, name, date, broadcast_start_ts")
    .gte("date", weekStart)
    .lte("date", weekEnd)
    .order("date", { ascending: true });
  const raw = ((data ?? []) as { id: string; name: string | null; date: string | null; broadcast_start_ts?: string | null }[]).find(
    (event) => (event.name ?? "").toLowerCase().includes("raw")
  );
  if (!raw) return null;
  return getEventBroadcastStartMs(raw);
}

export async function multiplierPicksAreOpen(params: {
  weekStart: string;
  weekEnd: string;
  previousWeekEnd: string | null;
  draftStatus: string | null | undefined;
}): Promise<{ open: boolean; locked: boolean; lockMs: number | null }> {
  const lockMs = await weekRawLockMs(params.weekStart, params.weekEnd);
  const locked = lockMs != null && Date.now() >= lockMs;
  if (params.draftStatus !== "completed" && params.draftStatus !== "ready_for_review") {
    return { open: false, locked, lockMs };
  }
  if (locked) return { open: false, locked: true, lockMs };
  if (!params.previousWeekEnd) return { open: true, locked: false, lockMs };
  const supabase = getAdminClient() ?? (await createClient());
  const { data } = await supabase
    .from("events")
    .select("id, date, status")
    .gte("date", params.weekStart > params.previousWeekEnd ? addDaysYmd(params.previousWeekEnd, -6) : params.previousWeekEnd)
    .lte("date", params.previousWeekEnd)
    .in("status", [...EVENT_STATUSES_FOR_SCORING, "upcoming", "live"]);
  const rows = (data ?? []) as { date: string | null; status: string | null }[];
  const last = [...rows].sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? ""))).at(-1);
  const lastDone = !last || String(last.status ?? "").toLowerCase() === "completed";
  return { open: lastDone, locked: false, lockMs };
}

async function points365BySlug(): Promise<Record<string, number>> {
  const today = getCivilYmdInPst(Date.now());
  const from = addDaysYmd(today, -365);
  const events = (await getScoringEvents()).filter((event) => {
    const date = String(event.date ?? "").slice(0, 10);
    return date >= from && date <= today;
  });
  const points = aggregateWrestlerPoints(
    events as { id: string; name: string; date: string; matches?: object[] }[],
    null
  );
  const out: Record<string, number> = {};
  for (const [slug, row] of Object.entries(points as Record<string, { rsPoints?: number; plePoints?: number; beltPoints?: number }>)) {
    out[slug] = (row.rsPoints ?? 0) + (row.plePoints ?? 0) + (row.beltPoints ?? 0);
  }
  return out;
}

function bestEligible(
  ids: string[],
  names: Record<string, string>,
  points: Record<string, number>,
  allowed: (id: string) => boolean
): string | null {
  const ranked = ids
    .filter(allowed)
    .map((id) => {
      return { id, pts: points[id] ?? 0, name: names[id] ?? id };
    })
    .sort((a, b) => b.pts - a.pts || a.name.localeCompare(b.name));
  return ranked[0]?.id ?? null;
}

export async function lockMultiplierWeekIfNeeded(params: {
  leagueId: string;
  weekStart: string;
  weekEnd: string;
  memberUserIds: string[];
  opponentIdsByUser: Record<string, string[]>;
  rosters: Record<string, { wrestler_id: string }[]>;
  names: Record<string, string>;
  scheduledWeeks?: string[];
}): Promise<MultiplierPick[]> {
  const lockMs = await weekRawLockMs(params.weekStart, params.weekEnd);
  if (lockMs == null || Date.now() < lockMs) {
    return getMultiplierPicksForWeek(params.leagueId, params.weekStart);
  }
  const admin = adminOrThrow();
  const existing = await getMultiplierPicksForWeek(params.leagueId, params.weekStart);
  const byUser = new Map(existing.map((pick) => [pick.user_id, pick]));
  const prior = await getLockedMultiplierPicks(params.leagueId, params.weekStart);
  const scheduled = params.scheduledWeeks?.map((week) => week.slice(0, 10));
  const uses = seasonUsesByWrestler(
    prior.filter((pick) => {
      const pickWeek = pick.week_start.slice(0, 10);
      if (pickWeek === params.weekStart.slice(0, 10)) return false;
      return !scheduled || scheduled.includes(pickWeek);
    })
  );
  const points = await points365BySlug();
  const now = new Date().toISOString();

  for (const userId of params.memberUserIds) {
    const current = byUser.get(userId);
    if (current?.locked_at) continue;
    const own = (params.rosters[userId] ?? []).map((row) => row.wrestler_id);
    const opponents = params.opponentIdsByUser[userId] ?? [];
    const opponentWrestlers = opponents.flatMap((oid) =>
      (params.rosters[oid] ?? []).map((row) => ({ owner: oid, id: row.wrestler_id }))
    );
    const multiplier =
      current?.multiplier_wrestler_id && own.includes(current.multiplier_wrestler_id)
        ? current.multiplier_wrestler_id
        : bestEligible(own, params.names, points, (id) => wrestlerCanBeMultiplied(uses[id]));
    let blockId = current?.block_wrestler_id ?? null;
    let blockOwner = current?.block_target_user_id ?? null;
    const blockStillValid =
      Boolean(blockId) &&
      opponentWrestlers.some((row) => row.id === blockId && (!blockOwner || row.owner === blockOwner)) &&
      wrestlerCanBeBlocked(uses[blockId!]);
    if (!blockStillValid) {
      const pick = bestEligible(
        opponentWrestlers.map((row) => row.id),
        params.names,
        points,
        (id) => wrestlerCanBeBlocked(uses[id])
      );
      blockId = pick;
      blockOwner = opponentWrestlers.find((row) => row.id === pick)?.owner ?? null;
    }
    await admin.from("league_multiplier_picks").upsert(
      {
        league_id: params.leagueId,
        week_start: params.weekStart,
        user_id: userId,
        multiplier_wrestler_id: multiplier,
        block_wrestler_id: blockId,
        block_target_user_id: blockOwner,
        locked_at: now,
        updated_at: now,
      },
      { onConflict: "league_id,week_start,user_id" }
    );
  }
  return getMultiplierPicksForWeek(params.leagueId, params.weekStart);
}

function opponentBlockedWrestler(
  pickByUser: Map<string, MultiplierPick>,
  opponentIds: string[],
  wrestlerId: string
): boolean {
  return opponentIds.some((oid) => {
    const opponentPick = pickByUser.get(oid);
    return Boolean(opponentPick?.locked_at) && opponentPick?.block_wrestler_id === wrestlerId;
  });
}

/** Wrestlers whose locked opponent block zeros their points for this week. */
export function blockedWrestlerIdsByOwner(params: {
  picks: MultiplierPick[];
  opponentIdsByUser: Record<string, string[]>;
  ownerWrestlerIds: Record<string, string[]>;
}): Record<string, Set<string>> {
  const out: Record<string, Set<string>> = {};
  const pickByUser = new Map(params.picks.map((pick) => [pick.user_id, pick]));
  for (const [userId, wrestlerIds] of Object.entries(params.ownerWrestlerIds)) {
    const opponents = params.opponentIdsByUser[userId] ?? [];
    const blocked = new Set<string>();
    for (const wrestlerId of wrestlerIds) {
      if (opponentBlockedWrestler(pickByUser, opponents, wrestlerId)) blocked.add(wrestlerId);
    }
    if (blocked.size > 0) out[userId] = blocked;
  }
  return out;
}

/** Extra matchup points from a locked 2x, unless an opponent blocked that wrestler. */
export function multiplierBonusByOwnerWrestler(params: {
  pointsByOwnerByWrestler: Record<string, Record<string, number>>;
  picks: MultiplierPick[];
  opponentIdsByUser: Record<string, string[]>;
}): Record<string, Record<string, number>> {
  const out: Record<string, Record<string, number>> = {};
  const pickByUser = new Map(params.picks.map((pick) => [pick.user_id, pick]));
  for (const [userId, pick] of pickByUser) {
    if (!pick.locked_at) continue;
    const wrestlerId = pick.multiplier_wrestler_id;
    if (!wrestlerId) continue;
    const opponents = params.opponentIdsByUser[userId] ?? [];
    if (opponentBlockedWrestler(pickByUser, opponents, wrestlerId)) continue;
    const extra = params.pointsByOwnerByWrestler[userId]?.[wrestlerId] ?? 0;
    if (!extra) continue;
    out[userId] = { ...(out[userId] ?? {}), [wrestlerId]: extra };
  }
  return out;
}

export function applyMultiplierWeekScores(params: {
  pointsByUserId: Record<string, number>;
  pointsByOwnerByWrestler: Record<string, Record<string, number>>;
  beltPointsByOwnerByWrestler?: Record<string, Record<string, number>>;
  picks: MultiplierPick[];
  opponentIdsByUser: Record<string, string[]>;
}): Record<string, number> {
  const next = { ...params.pointsByUserId };
  const ownerWrestlerIds: Record<string, string[]> = {};
  for (const userId of new Set([
    ...Object.keys(params.pointsByOwnerByWrestler),
    ...Object.keys(params.beltPointsByOwnerByWrestler ?? {}),
    ...Object.keys(params.opponentIdsByUser),
  ])) {
    ownerWrestlerIds[userId] = [
      ...new Set([
        ...Object.keys(params.pointsByOwnerByWrestler[userId] ?? {}),
        ...Object.keys(params.beltPointsByOwnerByWrestler?.[userId] ?? {}),
      ]),
    ];
  }
  const blocked = blockedWrestlerIdsByOwner({
    picks: params.picks,
    opponentIdsByUser: params.opponentIdsByUser,
    ownerWrestlerIds,
  });
  for (const [userId, wrestlerIds] of Object.entries(blocked)) {
    let lost = 0;
    for (const wrestlerId of wrestlerIds) {
      lost += params.pointsByOwnerByWrestler[userId]?.[wrestlerId] ?? 0;
      lost += params.beltPointsByOwnerByWrestler?.[userId]?.[wrestlerId] ?? 0;
    }
    if (lost) next[userId] = (next[userId] ?? 0) - lost;
  }
  const bonus = multiplierBonusByOwnerWrestler(params);
  for (const [userId, byWrestler] of Object.entries(bonus)) {
    const extra = Object.values(byWrestler).reduce((sum, pts) => sum + pts, 0);
    if (extra) next[userId] = (next[userId] ?? 0) + extra;
  }
  return next;
}

export async function saveMultiplierPick(params: {
  leagueId: string;
  userId: string;
  weekStart: string;
  multiplierWrestlerId: string | null;
  blockWrestlerId: string | null;
  blockTargetUserId: string | null;
}): Promise<{ error?: string }> {
  const weekStart = params.weekStart.slice(0, 10);
  const existingClient = await multiplierPicksClient();
  const existing = await existingClient
    .from("league_multiplier_picks")
    .select("locked_at")
    .eq("league_id", params.leagueId)
    .eq("week_start", weekStart)
    .eq("user_id", params.userId)
    .maybeSingle();
  if ((existing.data as { locked_at?: string | null } | null)?.locked_at) {
    return { error: "Picks are locked for this week." };
  }
  const row = {
    league_id: params.leagueId,
    week_start: weekStart,
    user_id: params.userId,
    multiplier_wrestler_id: params.multiplierWrestlerId,
    block_wrestler_id: params.blockWrestlerId,
    block_target_user_id: params.blockTargetUserId,
    updated_at: new Date().toISOString(),
  };
  const write = async (client: Awaited<ReturnType<typeof createClient>> | NonNullable<ReturnType<typeof getAdminClient>>) =>
    client.from("league_multiplier_picks").upsert(row, { onConflict: "league_id,week_start,user_id" }).select(MULTIPLIER_PICK_SELECT);
  const userClient = await createClient();
  let result = await write(userClient);
  if (result.error || !result.data?.length) {
    const admin = getAdminClient();
    if (admin) {
      const lockedAgain = await admin
        .from("league_multiplier_picks")
        .select("locked_at")
        .eq("league_id", params.leagueId)
        .eq("week_start", weekStart)
        .eq("user_id", params.userId)
        .maybeSingle();
      if ((lockedAgain.data as { locked_at?: string | null } | null)?.locked_at) {
        return { error: "Picks are locked for this week." };
      }
      result = await write(admin);
    }
  }
  if (result.error || result.status === 404) {
    const message = result.error?.message?.trim() ?? "";
    if (
      result.status === 404 ||
      result.error?.code === "42P01" ||
      /relation .* does not exist/i.test(message) ||
      /could not find the table/i.test(message)
    ) {
      return {
        error:
          "Multiplier picks are not enabled in the database yet. Run supabase/league_multiplier_picks.sql in the Supabase SQL editor.",
      };
    }
    return { error: message || "Could not save that pick." };
  }
  if (!result.data?.length) return { error: "Could not save that pick." };
  return {};
}

export function weekEndSunday(weekStart: string): string {
  return getSundayOfWeek(weekStart);
}
