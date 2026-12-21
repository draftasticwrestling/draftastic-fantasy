/**
 * Client-safe multiplier/block rules. Keep this file free of server imports
 * so roster UI can show remaining uses without pulling in next/headers.
 */

export const MULTIPLIER_LEAGUE_SLUG = "multiplier-test-rtwm-h2h";
export const MULTIPLIER_SEASON_CAP = 2;

export type WrestlerSeasonUses = {
  multipliersUsed: number;
  blocksUsed: number;
};

export function leagueUsesMultipliers(slug: string | null | undefined): boolean {
  return (slug ?? "").trim() === MULTIPLIER_LEAGUE_SLUG;
}

export function wrestlerCanBeMultiplied(uses: WrestlerSeasonUses | undefined): boolean {
  return (uses?.multipliersUsed ?? 0) < MULTIPLIER_SEASON_CAP;
}

export function wrestlerCanBeBlocked(uses: WrestlerSeasonUses | undefined): boolean {
  if ((uses?.blocksUsed ?? 0) >= MULTIPLIER_SEASON_CAP) return false;
  if ((uses?.multipliersUsed ?? 0) >= MULTIPLIER_SEASON_CAP) return false;
  return true;
}

export function multiplierAvailability(uses: WrestlerSeasonUses | undefined): {
  multipliersLeft: number;
  blocksLeft: number;
} {
  const multipliersUsed = uses?.multipliersUsed ?? 0;
  const blocksUsed = uses?.blocksUsed ?? 0;
  return {
    multipliersLeft: Math.max(0, MULTIPLIER_SEASON_CAP - multipliersUsed),
    blocksLeft: wrestlerCanBeBlocked(uses) ? Math.max(0, MULTIPLIER_SEASON_CAP - blocksUsed) : 0,
  };
}

/** Season counts include a scheduled week only after that week has locked. */
export function lockedPicksForSeasonCounts<T extends { week_start: string; locked_at: string | null }>(
  picks: T[],
  weekStart: string,
  weekLocked: boolean,
  scheduledWeeks: string[]
): T[] {
  const week = weekStart.slice(0, 10);
  const allowed = new Set(scheduledWeeks.map((value) => value.slice(0, 10)));
  return picks.filter((pick) => {
    if (!pick.locked_at) return false;
    const pickWeek = pick.week_start.slice(0, 10);
    if (!allowed.has(pickWeek)) return false;
    if (pickWeek < week) return true;
    return weekLocked && pickWeek === week;
  });
}
