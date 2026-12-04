/** Matches the last-league slug stored in the browser so the personal page can open that league. */
export const LAST_LEAGUE_STORAGE_KEY = "draftastic_last_league_slug";
export const LAST_LEAGUE_COOKIE = "draftastic_last_league";

export function rememberLastLeague(slug: string): void {
  const value = slug.trim();
  if (!value || typeof window === "undefined") return;
  try {
    localStorage.setItem(LAST_LEAGUE_STORAGE_KEY, value);
  } catch {
    /* ignore */
  }
  writeLastLeagueCookie(value);
}

export function writeLastLeagueCookie(slug: string): void {
  const value = slug.trim();
  if (!value || typeof document === "undefined") return;
  document.cookie = `${LAST_LEAGUE_COOKIE}=${encodeURIComponent(value)}; path=/; max-age=34560000; samesite=lax`;
}
