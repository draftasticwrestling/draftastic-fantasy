import { unstable_cache } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isBeatTheFoundersManager } from "@/lib/beatTheFoundersLeague";
import { factionDisplayName } from "@/lib/factionName";
import {
  computeMatchupWltByUserId,
  getCurrentWeekStart,
  getLeagueWeeklyMatchups,
  getPlayoffBracket,
  getPlayoffFinalStandings,
  getPointsByOwnerForLeagueWithBonuses,
  getScheduledMatchupsForWeek,
  getWeeksInRange,
  getXpSeededMemberUserIds,
  type WeekMatchup,
  type WeeklyMatchupResult,
} from "@/lib/leagueMatchups";
import { getEffectiveLeagueStartDate } from "@/lib/leagues";
import { resolvedManagerAvatarUrl } from "@/lib/managerAvatarBucket";
import { leagueUsesHeadToHeadRecords } from "@/lib/leagueStructure";
import { FOUNDERS_LEAGUE_SLUG } from "@/lib/salaryCapWeeklyLimits";
import { getAdminClient } from "@/lib/supabase/admin";

export type FoundersPublicStanding = {
  userId: string;
  name: string;
  managerName: string;
  avatarUrl: string | null;
  isFounder: boolean;
  wins: number;
  losses: number;
  ties: number;
  points: number;
};

export type FoundersPublicMatchupSide = {
  userId: string;
  name: string;
  avatarUrl: string | null;
  points: number;
};

export type FoundersPublicMatchup = {
  sides: FoundersPublicMatchupSide[];
};

export type FoundersPublicWeek = {
  weekStart: string;
  label: string;
  finalized: boolean;
  matchups: FoundersPublicMatchup[];
};

export type FoundersPublicWrestler = {
  id: string;
  name: string;
  imageUrl: string | null;
};

export type FoundersPublicRoster = {
  userId: string;
  name: string;
  managerName: string;
  avatarUrl: string | null;
  isFounder: boolean;
  catchphrase: string | null;
  wrestlers: FoundersPublicWrestler[];
};

export type FoundersPublicBoard = {
  leagueName: string;
  currentWeekStart: string | null;
  standings: FoundersPublicStanding[];
  weeks: FoundersPublicWeek[];
  rosters: FoundersPublicRoster[];
};

type MemberRow = {
  user_id: string;
  team_name: string | null;
  manager_avatar_url: string | null;
  manager_catchphrase: string | null;
  display_name: string | null;
  avatar_url: string | null;
};

function cleanText(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\u0000-\u001F\u007F]/g, "").trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function formatFoundersPoints(n: number): string {
  if (!Number.isFinite(n)) return "0";
  const rounded = Math.round(n * 100) / 100;
  return rounded.toFixed(2).replace(/\.?0+$/, "");
}

export function formatFoundersRecord(row: { wins: number; losses: number; ties: number }): string {
  if (row.ties > 0) return `${row.wins}-${row.losses}-${row.ties}`;
  return `${row.wins}-${row.losses}`;
}

export function formatFoundersWeekLabel(weekStart: string): string {
  const start = new Date(`${weekStart}T12:00:00Z`);
  if (Number.isNaN(start.getTime())) return weekStart;
  const end = new Date(start);
  end.setUTCDate(end.getUTCDate() + 6);
  const fmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return `${fmt.format(start)} – ${fmt.format(end)}, ${end.getUTCFullYear()}`;
}

export function pickFoundersWeek(
  weekStarts: string[],
  requested: string | null | undefined,
  currentWeekStart: string | null
): string | null {
  if (requested && weekStarts.includes(requested)) return requested;
  if (currentWeekStart && weekStarts.includes(currentWeekStart)) return currentWeekStart;
  const today = new Date().toISOString().slice(0, 10);
  const started = weekStarts.filter((weekStart) => weekStart <= today);
  return started[started.length - 1] ?? weekStarts[0] ?? null;
}

async function rowsInChunks<T>(
  ids: string[],
  load: (chunk: string[]) => Promise<T[]>
): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    out.push(...(await load(ids.slice(i, i + 100))));
  }
  return out;
}

async function loadMembers(admin: SupabaseClient, leagueId: string): Promise<MemberRow[]> {
  const { data: memberData, error } = await admin
    .from("league_members")
    .select("user_id, team_name, manager_avatar_url, manager_catchphrase, joined_at")
    .eq("league_id", leagueId)
    .order("joined_at", { ascending: true })
    .limit(200);
  if (error || !memberData?.length) return [];

  const userIds = [...new Set(memberData.map((row) => String(row.user_id ?? "")).filter(Boolean))];
  const { data: profiles } = await admin
    .from("profiles")
    .select("id, display_name, avatar_url")
    .in("id", userIds);
  const profileById = new Map(
    (profiles ?? []).map((profile) => [
      String((profile as { id: string }).id),
      profile as { display_name: string | null; avatar_url: string | null },
    ])
  );

  return memberData.map((row) => {
    const userId = String(row.user_id);
    const profile = profileById.get(userId);
    return {
      user_id: userId,
      team_name: (row.team_name as string | null) ?? null,
      manager_avatar_url: (row.manager_avatar_url as string | null) ?? null,
      manager_catchphrase: (row.manager_catchphrase as string | null) ?? null,
      display_name: profile?.display_name ?? null,
      avatar_url: profile?.avatar_url ?? null,
    };
  });
}

function buildWeekMatchups(
  week: WeeklyMatchupResult,
  pairings: WeekMatchup[],
  nameByUserId: Map<string, { name: string; avatarUrl: string | null }>
): FoundersPublicMatchup[] {
  return pairings.map((pairing) => ({
    sides: pairing.userIds.map((userId) => {
      const identity = nameByUserId.get(userId);
      return {
        userId,
        name: identity?.name ?? "Faction",
        avatarUrl: identity?.avatarUrl ?? null,
        points: week.pointsByUserId[userId] ?? 0,
      };
    }),
  }));
}

async function loadBeatTheFoundersPublicBoardUncached(): Promise<FoundersPublicBoard | null> {
  try {
    return await loadBeatTheFoundersPublicBoardInner();
  } catch (error) {
    console.error(
      "Beat the Founders public board failed:",
      error instanceof Error ? error.message : "unknown error"
    );
    return null;
  }
}

async function loadBeatTheFoundersPublicBoardInner(): Promise<FoundersPublicBoard | null> {
  const admin = getAdminClient();
  if (!admin) return null;

  const { data: league, error } = await admin
    .from("leagues")
    .select(
      "id, name, slug, start_date, end_date, draft_date, season_slug, league_type, max_teams, draft_status"
    )
    .eq("slug", FOUNDERS_LEAGUE_SLUG)
    .maybeSingle();
  if (error || !league) return null;

  const leagueId = String(league.id);
  const members = await loadMembers(admin, leagueId);
  if (members.length === 0) return null;

  const [weeklyMatchups, pointsByOwner, seededMemberUserIds] = await Promise.all([
    getLeagueWeeklyMatchups(leagueId, admin),
    getPointsByOwnerForLeagueWithBonuses(leagueId, admin),
    getXpSeededMemberUserIds(
      members.map((member) => member.user_id),
      admin
    ),
  ]);

  const leagueStart = getEffectiveLeagueStartDate(league);
  const leagueEnd = String(league.end_date ?? "");
  const weekStarts = getWeeksInRange(leagueStart, leagueEnd);
  const memberUserIds = members.map((member) => member.user_id);
  const usesRecords = leagueUsesHeadToHeadRecords(league.league_type);
  const scheduleArgs = {
    weekStarts,
    memberUserIds,
    seededMemberUserIds,
    maxTeams: league.max_teams ?? null,
    draftStatus: league.draft_status ?? null,
    weeklyResults: weeklyMatchups,
    breakTiedWeeksWithSeasonPoints: false,
    leagueSlug: league.slug,
  };
  const wltByUserId = usesRecords
    ? computeMatchupWltByUserId(league.league_type, memberUserIds, weeklyMatchups, {
        matchupResolver: (week) =>
          getScheduledMatchupsForWeek({
            weekStart: week.weekStart,
            ...scheduleArgs,
          }),
        breakTiedWeeksWithSeasonPoints: false,
      })
    : {};

  const nameByUserId = new Map(
    members.map((member) => {
      const name = factionDisplayName(member, "Faction");
      return [
        member.user_id,
        {
          name,
          managerName: cleanText(member.display_name) ?? name,
          avatarUrl: resolvedManagerAvatarUrl(member),
          isFounder: isBeatTheFoundersManager(member.user_id),
          catchphrase: cleanText(member.manager_catchphrase),
        },
      ] as const;
    })
  );

  let orderedIds = [...memberUserIds].sort((a, b) => {
    if (usesRecords) {
      const wa = wltByUserId[a] ?? { w: 0, l: 0, t: 0 };
      const wb = wltByUserId[b] ?? { w: 0, l: 0, t: 0 };
      if (wb.w !== wa.w) return wb.w - wa.w;
      if (wa.l !== wb.l) return wa.l - wb.l;
      if (wb.t !== wa.t) return wb.t - wa.t;
    }
    return (pointsByOwner[b] ?? 0) - (pointsByOwner[a] ?? 0);
  });

  if (usesRecords) {
    const finalStandings = getPlayoffFinalStandings(getPlayoffBracket(scheduleArgs));
    if (finalStandings) {
      const rankByUserId = new Map(finalStandings.map((row) => [row.userId, row.rank]));
      orderedIds = [...memberUserIds].sort((a, b) => {
        const ra = rankByUserId.get(a) ?? 999;
        const rb = rankByUserId.get(b) ?? 999;
        if (ra !== rb) return ra - rb;
        return a.localeCompare(b);
      });
    }
  }

  const standings: FoundersPublicStanding[] = orderedIds.map((userId) => {
    const identity = nameByUserId.get(userId);
    const record = wltByUserId[userId] ?? { w: 0, l: 0, t: 0 };
    return {
      userId,
      name: identity?.name ?? "Faction",
      managerName: identity?.managerName ?? "Manager",
      avatarUrl: identity?.avatarUrl ?? null,
      isFounder: identity?.isFounder ?? false,
      wins: record.w,
      losses: record.l,
      ties: record.t,
      points: pointsByOwner[userId] ?? 0,
    };
  });

  const weekByStart = new Map(weeklyMatchups.map((week) => [week.weekStart, week]));
  const weeks: FoundersPublicWeek[] = weekStarts.map((weekStart) => {
    const week = weekByStart.get(weekStart) ?? {
      weekStart,
      weekEnd: weekStart,
      pointsByUserId: {},
      winnerUserId: null,
      beltHolderUserId: null,
      beltRetained: false,
      weeklyWinPoints: 0,
      beltPoints: 0,
      weekScoringFinalized: false,
    };
    return {
      weekStart,
      label: formatFoundersWeekLabel(weekStart),
      finalized: Boolean(week.weekScoringFinalized),
      matchups: buildWeekMatchups(
        week,
        getScheduledMatchupsForWeek({ weekStart, ...scheduleArgs }),
        nameByUserId
      ),
    };
  });

  const { data: rosterRows, error: rosterError } = await admin
    .from("league_rosters")
    .select("user_id, wrestler_id")
    .eq("league_id", leagueId)
    .is("released_at", null)
    .limit(5000);
  const activeRows = rosterError
    ? []
    : ((rosterRows ?? []) as Array<{ user_id: string; wrestler_id: string }>);
  const wrestlerIds = [...new Set(activeRows.map((row) => row.wrestler_id).filter(Boolean))];
  const wrestlerRows = await rowsInChunks(wrestlerIds, async (chunk) => {
    const { data } = await admin.from("wrestlers").select("id, name, image_url").in("id", chunk);
    return (data ?? []) as Array<{ id: string; name: string | null; image_url: string | null }>;
  });
  const wrestlerById = new Map(
    wrestlerRows.map((wrestler) => [
      wrestler.id,
      {
        id: wrestler.id,
        name: cleanText(wrestler.name) ?? "Wrestler",
        imageUrl: cleanText(wrestler.image_url),
      },
    ])
  );

  const wrestlersByUser = new Map<string, FoundersPublicWrestler[]>();
  for (const row of activeRows) {
    const wrestler = wrestlerById.get(row.wrestler_id);
    if (!wrestler) continue;
    const list = wrestlersByUser.get(row.user_id) ?? [];
    list.push(wrestler);
    wrestlersByUser.set(row.user_id, list);
  }

  const rosters: FoundersPublicRoster[] = orderedIds.map((userId) => {
    const identity = nameByUserId.get(userId);
    const wrestlers = [...(wrestlersByUser.get(userId) ?? [])].sort((a, b) =>
      a.name.localeCompare(b.name)
    );
    return {
      userId,
      name: identity?.name ?? "Faction",
      managerName: identity?.managerName ?? "Manager",
      avatarUrl: identity?.avatarUrl ?? null,
      isFounder: identity?.isFounder ?? false,
      catchphrase: identity?.catchphrase ?? null,
      wrestlers,
    };
  });

  return {
    leagueName: cleanText(league.name as string | null) ?? "Beat the Founders",
    currentWeekStart: getCurrentWeekStart(leagueStart, leagueEnd),
    standings,
    weeks,
    rosters,
  };
}

export const loadBeatTheFoundersPublicBoard = unstable_cache(
  loadBeatTheFoundersPublicBoardUncached,
  ["beat-the-founders-public-board-v1"],
  { revalidate: 120 }
);
