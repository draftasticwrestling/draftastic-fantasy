/** League-scoped manager page: avatar, XP, belts, and achievements. */
export function managerProfileHref(leagueSlug: string, userId: string): string {
  return `/leagues/${encodeURIComponent(leagueSlug)}/managers/${encodeURIComponent(userId)}`;
}
