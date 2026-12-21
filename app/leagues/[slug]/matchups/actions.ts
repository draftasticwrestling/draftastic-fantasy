"use server";

import { getServerAuth } from "@/lib/supabase/serverAuth";
import { getLeagueBySlug, getLeagueMembers, getRostersForLeagueForWeek } from "@/lib/leagues";
import { getSundayOfWeek } from "@/lib/fantasyWeekBounds";
import {
  getLeagueWeeklyMatchups,
  getScheduledMatchupsForWeek,
  getWeeksInRange,
  getXpSeededMemberUserIds,
} from "@/lib/leagueMatchups";
import { getEffectiveLeagueStartDate } from "@/lib/leagues";
import {
  getLockedMultiplierPicks,
  leagueUsesMultipliers,
  lockedPicksForSeasonCounts,
  multiplierPicksAreOpen,
  saveMultiplierPick,
  seasonUsesByWrestler,
  wrestlerCanBeBlocked,
  wrestlerCanBeMultiplied,
} from "@/lib/multiplierLeague";

export async function saveMultiplierPickAction(params: {
  leagueSlug: string;
  weekStart: string;
  multiplierWrestlerId: string | null;
  blockWrestlerId: string | null;
  blockTargetUserId: string | null;
}): Promise<{ error?: string }> {
  const { user } = await getServerAuth();
  if (!user) return { error: "Not authenticated." };
  const league = await getLeagueBySlug(params.leagueSlug);
  if (!league || !leagueUsesMultipliers(league.slug)) return { error: "This league does not use multipliers." };

  const weekStart = params.weekStart.slice(0, 10);
  const weekEnd = getSundayOfWeek(weekStart);
  const leagueStart = getEffectiveLeagueStartDate(league);
  const weeks = getWeeksInRange(leagueStart, league.end_date ?? "");
  const weekIndex = weeks.indexOf(weekStart);
  if (weekIndex < 0) return { error: "That week is not on the schedule." };
  const previousWeekEnd = weekIndex > 0 ? getSundayOfWeek(weeks[weekIndex - 1]!) : null;
  const window = await multiplierPicksAreOpen({
    weekStart,
    weekEnd,
    previousWeekEnd,
    draftStatus: league.draft_status,
  });
  if (!window.open) return { error: window.locked ? "Picks are locked for this week." : "Picks are not open yet." };

  const [members, rosters, matchups] = await Promise.all([
    getLeagueMembers(league.id),
    getRostersForLeagueForWeek(league.id, weekStart),
    getLeagueWeeklyMatchups(league.id),
  ]);
  const memberUserIds = members.map((member) => member.user_id);
  const seeded = await getXpSeededMemberUserIds(memberUserIds);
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
  const game = games.find((entry) => entry.userIds.includes(user.id));
  if (!game) return { error: "You do not have a matchup this week." };

  const own = new Set((rosters[user.id] ?? []).map((entry) => entry.wrestler_id));
  const opponents = game.userIds.filter((id) => id !== user.id);
  const opponentRoster = new Map<string, string>();
  for (const opponentId of opponents) {
    for (const entry of rosters[opponentId] ?? []) opponentRoster.set(entry.wrestler_id, opponentId);
  }

  const uses = seasonUsesByWrestler(
    lockedPicksForSeasonCounts(await getLockedMultiplierPicks(league.id), weekStart, window.locked, weeks)
  );
  const multiplier = params.multiplierWrestlerId?.trim() || null;
  const block = params.blockWrestlerId?.trim() || null;
  if (multiplier && (!own.has(multiplier) || !wrestlerCanBeMultiplied(uses[multiplier]))) {
    return { error: "That wrestler cannot be multiplied." };
  }
  if (block) {
    const owner = opponentRoster.get(block);
    if (!owner || (params.blockTargetUserId && params.blockTargetUserId !== owner)) {
      return { error: "Block one wrestler on one opponent's roster." };
    }
    if (!wrestlerCanBeBlocked(uses[block])) return { error: "That wrestler cannot be blocked." };
  }

  const saved = await saveMultiplierPick({
    leagueId: league.id,
    userId: user.id,
    weekStart,
    multiplierWrestlerId: multiplier,
    blockWrestlerId: block,
    blockTargetUserId: block ? opponentRoster.get(block) ?? params.blockTargetUserId : null,
  });
  if (saved.error) return saved;
  return {};
}
