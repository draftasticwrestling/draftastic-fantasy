import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import ManagerShowcase from "@/app/components/ManagerShowcase";
import { LAST_LEAGUE_COOKIE } from "@/lib/lastLeagueCookie";
import { loadMyLeaguesHome } from "@/lib/myLeaguesHome";
import { resolveManagerPresetDisplayUrl } from "@/lib/managerAvatarPresets";
import { getServerAuth } from "@/lib/supabase/serverAuth";

export const metadata = {
  title: "My Leagues — Draftastic Fantasy",
  description: "Your avatar, XP level, current league, belts, and achievements",
};

export default async function MyLeaguesPage() {
  const { supabase, user } = await getServerAuth();
  if (!user) {
    redirect("/auth/sign-in?next=/my-leagues");
  }

  const jar = await cookies();
  const preferred = jar.get(LAST_LEAGUE_COOKIE)?.value ?? null;
  const home = await loadMyLeaguesHome(supabase, user.id, preferred ? decodeURIComponent(preferred) : null);
  if (!home) {
    redirect("/leagues");
  }

  const avatarSrc = home.avatarUrl ? resolveManagerPresetDisplayUrl(home.avatarUrl) : null;

  return (
    <ManagerShowcase
      backHref="/"
      backLabel="← Home"
      kicker="My Leagues"
      displayName={home.displayName}
      avatarUrl={avatarSrc}
      levelLabel={home.level.label}
      totalXp={home.totalXp}
      league={{
        heading: "Current league",
        name: home.current.name,
        role: home.current.role,
        teamName: home.current.teamName,
        visibility: home.current.visibility,
        startDate: home.current.startDate,
        endDate: home.current.endDate,
        openHref: `/leagues/${home.current.slug}`,
        openLabel: "Open league",
      }}
      otherLeagues={home.others}
      belts={home.belts}
      achievements={home.achievements}
    />
  );
}
