import { notFound, redirect } from "next/navigation";
import ManagerShowcase from "@/app/components/ManagerShowcase";
import { getLeagueBySlug, getLeagueMembers } from "@/lib/leagues";
import { loadManagerShowcase } from "@/lib/myLeaguesHome";
import { resolvedManagerAvatarUrl } from "@/lib/managerAvatarBucket";
import { getServerAuth } from "@/lib/supabase/serverAuth";

const USER_ID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; userId: string }>;
}) {
  const { slug } = await params;
  const league = await getLeagueBySlug(slug);
  const leagueName = league?.name?.trim() || "League";
  return {
    title: `Manager — ${leagueName} — Draftastic Fantasy`,
    description: `XP, belts, and achievements in ${leagueName}`,
  };
}

export default async function LeagueManagerPage({
  params,
}: {
  params: Promise<{ slug: string; userId: string }>;
}) {
  const { slug, userId } = await params;
  if (!USER_ID_RE.test(userId)) notFound();

  const { user } = await getServerAuth();
  const next = `/leagues/${encodeURIComponent(slug)}/managers/${encodeURIComponent(userId)}`;
  if (!user) {
    redirect(`/auth/sign-in?next=${encodeURIComponent(next)}`);
  }

  const league = await getLeagueBySlug(slug);
  if (!league) notFound();

  const members = await getLeagueMembers(league.id);
  const viewerIsMember = members.some((member) => member.user_id === user.id);
  const target = members.find((member) => member.user_id === userId);
  if (!viewerIsMember || !target) notFound();

  const showcase = await loadManagerShowcase(userId);
  const displayName = target.display_name?.trim() || showcase.displayName;
  const start = league.start_date ? String(league.start_date).slice(0, 10) : null;
  const end = league.end_date ? String(league.end_date).slice(0, 10) : null;

  return (
    <ManagerShowcase
      backHref={`/leagues/${slug}`}
      backLabel={`← ${league.name}`}
      kicker="Manager"
      displayName={displayName}
      avatarUrl={resolvedManagerAvatarUrl(target)}
      levelLabel={showcase.level.label}
      totalXp={showcase.totalXp}
      catchphrase={target.manager_catchphrase}
      league={{
        heading: "This league",
        name: league.name,
        role: target.role === "commissioner" ? "commissioner" : "owner",
        teamName: target.team_name?.trim() || null,
        visibility: String(league.visibility_type ?? "").toLowerCase() === "public" ? "public" : "private",
        startDate: start,
        endDate: end,
        openHref: `/leagues/${slug}/team/${encodeURIComponent(userId)}`,
        openLabel: "View roster",
      }}
      belts={showcase.belts}
      achievements={showcase.achievements}
    />
  );
}
