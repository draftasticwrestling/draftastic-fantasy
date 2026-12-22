import { getSundayOfWeek } from "@/lib/fantasyWeekBounds";
import {
  getLeagueWeeklyMatchups,
  getScheduledMatchupsForWeek,
  getXpSeededMemberUserIds,
} from "@/lib/leagueMatchups";
import { getRostersForLeagueForWeek, type League, type LeagueMember, type LeagueRosterEntry } from "@/lib/leagues";
import { factionDisplayName } from "@/lib/factionName";
import {
  getLockedMultiplierPicks,
  getMultiplierPicksForWeek,
  lockMultiplierWeekIfNeeded,
  lockedPicksForSeasonCounts,
  multiplierPicksAreOpen,
  seasonUsesByWrestler,
  wrestlerCanBeBlocked,
  wrestlerCanBeMultiplied,
  type MultiplierPick,
} from "@/lib/multiplierLeague";
import type { MultiplierWrestlerUse } from "./MultiplierPickControls";
import type { MultiplierLockedMark } from "./MultiplierLockedMarks";

export type MultiplierWeekUi = {
  open: boolean;
  locked: boolean;
  lockLabel: string | null;
  uses: Record<string, MultiplierWrestlerUse>;
  myPick: MultiplierPick | null;
  revealed: { ownerName: string; multiplierName: string | null; blockName: string | null }[];
  lockedMarksByOwner: Record<string, Record<string, MultiplierLockedMark>>;
  lockedPicks: MultiplierPick[];
};

export function lockedMarksByOwnerFromPicks(
  picks: MultiplierPick[]
): Record<string, Record<string, MultiplierLockedMark>> {
  const out: Record<string, Record<string, MultiplierLockedMark>> = {};
  const mark = (ownerId: string, wrestlerId: string, key: keyof MultiplierLockedMark) => {
    const owner = out[ownerId] ?? {};
    const current = owner[wrestlerId] ?? { multiplied: false, blocked: false };
    current[key] = true;
    owner[wrestlerId] = current;
    out[ownerId] = owner;
  };
  for (const pick of picks) {
    if (pick.multiplier_wrestler_id) mark(pick.user_id, pick.multiplier_wrestler_id, "multiplied");
    if (pick.block_wrestler_id && pick.block_target_user_id) {
      mark(pick.block_target_user_id, pick.block_wrestler_id, "blocked");
    }
  }
  return out;
}

export async function loadMultiplierWeekUi({
  league,
  userId,
  weekStart,
  weeks,
  members,
  memberByUserId,
  matchups,
  seededMemberUserIds,
  rosters,
  wrestlerNames,
}: {
  league: League;
  userId: string;
  weekStart: string;
  weeks: string[];
  members: LeagueMember[];
  memberByUserId: Record<string, LeagueMember>;
  matchups: Awaited<ReturnType<typeof getLeagueWeeklyMatchups>>;
  seededMemberUserIds: string[];
  rosters: Record<string, LeagueRosterEntry[]>;
  wrestlerNames: Record<string, string>;
}): Promise<MultiplierWeekUi> {
  const weekEnd = getSundayOfWeek(weekStart);
  const weekIndex = weeks.indexOf(weekStart);
  const previousWeekEnd = weekIndex > 0 ? getSundayOfWeek(weeks[weekIndex - 1]!) : null;
  const window = await multiplierPicksAreOpen({
    weekStart,
    weekEnd,
    previousWeekEnd,
    draftStatus: league.draft_status,
  });
  const memberUserIds = members.map((member) => member.user_id);
  const seeded =
    seededMemberUserIds.length === memberUserIds.length
      ? seededMemberUserIds
      : await getXpSeededMemberUserIds(memberUserIds);
  const games = getScheduledMatchupsForWeek({
    weekStart,
    weekStarts: weeks,
    memberUserIds,
    seededMemberUserIds: seeded,
    maxTeams: league.max_teams ?? null,
    draftStatus: league.draft_status ?? null,
    weeklyResults: matchups,
    leagueSlug: league.slug,
  });
  const opponentIdsByUser: Record<string, string[]> = {};
  for (const game of games) {
    for (const id of game.userIds) opponentIdsByUser[id] = game.userIds.filter((other) => other !== id);
  }
  const weekRosters = Object.keys(rosters).length ? rosters : await getRostersForLeagueForWeek(league.id, weekStart);
  const names = { ...wrestlerNames };
  if (window.locked) {
    await lockMultiplierWeekIfNeeded({
      leagueId: league.id,
      weekStart,
      weekEnd,
      memberUserIds,
      opponentIdsByUser,
      rosters: weekRosters,
      names,
      scheduledWeeks: weeks,
    });
  }
  const picks = await getMultiplierPicksForWeek(league.id, weekStart);
  const myPick = picks.find((pick) => pick.user_id === userId) ?? null;
  const seasonUses = seasonUsesByWrestler(
    lockedPicksForSeasonCounts(await getLockedMultiplierPicks(league.id), weekStart, window.locked, weeks)
  );
  const uses: Record<string, MultiplierWrestlerUse> = {};
  const rosteredIds = new Set(
    Object.values(weekRosters).flatMap((rows) => rows.map((entry) => entry.wrestler_id))
  );
  for (const wrestlerId of rosteredIds) {
    const row = seasonUses[wrestlerId];
    uses[wrestlerId] = {
      multipliersUsed: row?.multipliersUsed ?? 0,
      blocksUsed: row?.blocksUsed ?? 0,
      canMultiply: wrestlerCanBeMultiplied(row),
      canBlock: wrestlerCanBeBlocked(row),
    };
  }
  const label = (id: string) => factionDisplayName(memberByUserId[id] ?? {}, "Manager");
  const revealed = window.locked
    ? picks.map((pick) => ({
        ownerName: label(pick.user_id),
        multiplierName: pick.multiplier_wrestler_id
          ? names[pick.multiplier_wrestler_id] ?? pick.multiplier_wrestler_id
          : null,
        blockName: pick.block_wrestler_id ? names[pick.block_wrestler_id] ?? pick.block_wrestler_id : null,
      }))
    : [];
  const lockLabel = window.lockMs
    ? new Date(window.lockMs).toLocaleString("en-US", {
        timeZone: "America/Los_Angeles",
        weekday: "short",
        hour: "numeric",
        minute: "2-digit",
      }) + " PT"
    : null;

  return {
    open: window.open,
    locked: window.locked,
    lockLabel,
    uses,
    myPick,
    revealed,
    lockedMarksByOwner: window.locked ? lockedMarksByOwnerFromPicks(picks) : {},
    lockedPicks: window.locked ? picks : [],
  };
}

export function MultiplierLeagueWeekSection({ ui }: { ui: MultiplierWeekUi }) {
  return (
    <>
      {ui.locked && ui.revealed.length > 0 ? (
        <section style={{ marginBottom: 24 }}>
          <h2 style={{ margin: "0 0 8px", fontSize: "1.05rem" }}>This week&apos;s multipliers and blocks</h2>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 14 }}>
            {ui.revealed.map((row) => (
              <li key={row.ownerName}>
                {row.ownerName}: multiplied {row.multiplierName ?? "—"}, blocked {row.blockName ?? "—"}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
