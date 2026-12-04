import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { leagueUsesMemberOnboarding } from "@/lib/leagueOnboarding";
import { leagueUsesSalaryCap } from "@/lib/leagueStructure";
import { listUserChampionshipWins, type ChampionDisplayRow } from "@/lib/leagueSeasonPlacements";
import { getAdminClient } from "@/lib/supabase/admin";
import { getXpLevelInfo, type XpLevelInfo } from "@/lib/xp/xpLevels";

export type MyLeagueCard = {
  id: string;
  name: string;
  slug: string;
  role: "commissioner" | "owner";
  teamName: string | null;
  startDate: string | null;
  endDate: string | null;
  visibility: "public" | "private";
};

export type EarnedAchievement = {
  id: string;
  title: string;
  detail: string;
  count: number;
};

export type MyLeaguesHome = {
  displayName: string;
  avatarUrl: string | null;
  totalXp: number;
  level: XpLevelInfo;
  current: MyLeagueCard;
  others: MyLeagueCard[];
  belts: ChampionDisplayRow[];
  achievements: EarnedAchievement[];
};

type MemberRow = {
  league_id: string;
  role: string;
  team_name?: string | null;
  onboarding_completed_at?: string | null;
  joined_at?: string | null;
  leagues:
    | {
        name?: string | null;
        slug?: string | null;
        start_date?: string | null;
        end_date?: string | null;
        is_archived?: boolean | null;
        visibility_type?: string | null;
        league_type?: string | null;
        season_slug?: string | null;
      }
    | Array<{
        name?: string | null;
        slug?: string | null;
        start_date?: string | null;
        end_date?: string | null;
        is_archived?: boolean | null;
        visibility_type?: string | null;
        league_type?: string | null;
        season_slug?: string | null;
      }>
    | null;
};

const ACHIEVEMENT_COPY: Record<string, { title: string; detail: string }> = {
  login_streak_30: { title: "30-day streak", detail: "Signed in 30 days in a row" },
  login_streak_10: { title: "10-day streak", detail: "Signed in 10 days in a row" },
  login_streak_3: { title: "3-day streak", detail: "Signed in 3 days in a row" },
  weekly_high_score: { title: "Weekly high score", detail: "Posted the high score in a league week" },
  league_started: { title: "League started", detail: "Joined a league that reached its start" },
  league_second_3: { title: "Runner-up", detail: "Finished second in a league" },
  league_second_4: { title: "Runner-up", detail: "Finished second in a league" },
  league_second_5: { title: "Runner-up", detail: "Finished second in a league" },
  league_second_6: { title: "Runner-up", detail: "Finished second in a league" },
};

function leagueOf(row: MemberRow): NonNullable<Exclude<MemberRow["leagues"], unknown[]>> | null {
  const value = row.leagues;
  if (!value) return null;
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

function onboardingFinished(row: MemberRow, league: NonNullable<ReturnType<typeof leagueOf>>): boolean {
  if (row.onboarding_completed_at?.trim()) return true;
  if (!leagueUsesMemberOnboarding(league)) return true;
  if (leagueUsesSalaryCap(league.league_type) && row.team_name?.trim()) return true;
  return false;
}

function toCard(row: MemberRow, league: NonNullable<ReturnType<typeof leagueOf>>): MyLeagueCard | null {
  const slug = league.slug?.trim();
  if (!slug) return null;
  return {
    id: row.league_id,
    name: league.name?.trim() || slug,
    slug,
    role: row.role === "commissioner" ? "commissioner" : "owner",
    teamName: row.team_name?.trim() || null,
    startDate: league.start_date?.slice(0, 10) || null,
    endDate: league.end_date?.slice(0, 10) || null,
    visibility: String(league.visibility_type ?? "").toLowerCase() === "public" ? "public" : "private",
  };
}

async function memberships(supabase: SupabaseClient, userId: string): Promise<MemberRow[]> {
  const withArchive = await supabase
    .from("league_members")
    .select(
      "league_id, role, team_name, onboarding_completed_at, joined_at, leagues!inner(name, slug, start_date, end_date, is_archived, visibility_type, league_type, season_slug)"
    )
    .eq("user_id", userId);
  if (!withArchive.error) return (withArchive.data ?? []) as unknown as MemberRow[];
  if (!/is_archived/i.test(withArchive.error.message ?? "")) return [];
  const fallback = await supabase
    .from("league_members")
    .select(
      "league_id, role, team_name, onboarding_completed_at, joined_at, leagues!inner(name, slug, start_date, end_date, visibility_type, league_type, season_slug)"
    )
    .eq("user_id", userId);
  if (fallback.error) return [];
  return (fallback.data ?? []) as unknown as MemberRow[];
}

async function earnedAchievements(supabase: SupabaseClient, userId: string): Promise<EarnedAchievement[]> {
  const { data, error } = await supabase
    .from("user_xp_ledger")
    .select("reason")
    .eq("user_id", userId)
    .in("reason", Object.keys(ACHIEVEMENT_COPY));
  if (error || !data) return [];
  const counts = new Map<string, number>();
  for (const row of data as Array<{ reason?: string }>) {
    const reason = row.reason ?? "";
    if (!ACHIEVEMENT_COPY[reason]) continue;
    const id = reason.startsWith("league_second_") ? "runner_up" : reason;
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const order = ["login_streak_30", "login_streak_10", "login_streak_3", "weekly_high_score", "league_started", "runner_up"];
  const out: EarnedAchievement[] = [];
  for (const id of order) {
    const count = counts.get(id) ?? 0;
    if (count === 0) continue;
    const copy =
      id === "runner_up" ? ACHIEVEMENT_COPY.league_second_3 : ACHIEVEMENT_COPY[id];
    if (!copy) continue;
    out.push({ id, title: copy.title, detail: copy.detail, count });
  }
  const streakIds = ["login_streak_30", "login_streak_10", "login_streak_3"];
  const bestStreak = out.find((item) => streakIds.includes(item.id));
  return out.filter((item) => !streakIds.includes(item.id) || item === bestStreak);
}

export type ManagerShowcaseData = {
  displayName: string;
  avatarUrl: string | null;
  totalXp: number;
  level: XpLevelInfo;
  belts: ChampionDisplayRow[];
  achievements: EarnedAchievement[];
};

/** XP, belts, and achievements for one manager. Uses the admin client so league mates can be shown. */
export async function loadManagerShowcase(userId: string): Promise<ManagerShowcaseData> {
  const blank = (): ManagerShowcaseData => ({
    displayName: "Manager",
    avatarUrl: null,
    totalXp: 0,
    level: getXpLevelInfo(0),
    belts: [],
    achievements: [],
  });
  const admin = getAdminClient();
  if (!admin) return blank();
  const [{ data: profile }, { data: xpRow }, belts, achievements] = await Promise.all([
    admin.from("profiles").select("display_name, avatar_url").eq("id", userId).maybeSingle(),
    admin.from("user_xp_state").select("total_xp").eq("user_id", userId).maybeSingle(),
    listUserChampionshipWins(admin, userId).catch(() => [] as ChampionDisplayRow[]),
    earnedAchievements(admin, userId),
  ]);
  const totalXp = Math.max(0, Number((xpRow as { total_xp?: number } | null)?.total_xp ?? 0));
  const profileRow = profile as { display_name?: string | null; avatar_url?: string | null } | null;
  return {
    displayName: profileRow?.display_name?.trim() || "Manager",
    avatarUrl: profileRow?.avatar_url?.trim() || null,
    totalXp,
    level: getXpLevelInfo(totalXp),
    belts,
    achievements,
  };
}

export async function loadMyLeaguesHome(
  supabase: SupabaseClient,
  userId: string,
  preferredSlug: string | null
): Promise<MyLeaguesHome | null> {
  const rows = await memberships(supabase, userId);
  const ready: Array<{ row: MemberRow; card: MyLeagueCard; joinedAt: string }> = [];
  for (const row of rows) {
    const league = leagueOf(row);
    if (!league || league.is_archived) continue;
    if (!onboardingFinished(row, league)) continue;
    const card = toCard(row, league);
    if (!card) continue;
    ready.push({ row, card, joinedAt: row.joined_at ?? "" });
  }
  if (ready.length === 0) return null;
  ready.sort((a, b) => b.joinedAt.localeCompare(a.joinedAt) || a.card.name.localeCompare(b.card.name));
  const preferred = preferredSlug?.trim();
  const current = ready.find((item) => item.card.slug === preferred) ?? ready[0];
  const others = ready.filter((item) => item.card.slug !== current.card.slug).map((item) => item.card);

  const [{ data: profile }, { data: xpRow }, belts, achievements] = await Promise.all([
    supabase.from("profiles").select("display_name, avatar_url").eq("id", userId).maybeSingle(),
    supabase.from("user_xp_state").select("total_xp").eq("user_id", userId).maybeSingle(),
    (async () => {
      const admin = getAdminClient();
      if (!admin) return [] as ChampionDisplayRow[];
      try {
        return await listUserChampionshipWins(admin, userId);
      } catch {
        return [] as ChampionDisplayRow[];
      }
    })(),
    earnedAchievements(supabase, userId),
  ]);

  const totalXp = Math.max(0, Number((xpRow as { total_xp?: number } | null)?.total_xp ?? 0));
  const profileRow = profile as { display_name?: string | null; avatar_url?: string | null } | null;
  return {
    displayName: profileRow?.display_name?.trim() || "Manager",
    avatarUrl: profileRow?.avatar_url?.trim() || null,
    totalXp,
    level: getXpLevelInfo(totalXp),
    current: current.card,
    others,
    belts,
    achievements,
  };
}
