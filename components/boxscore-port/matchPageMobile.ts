/** Match detail stays desktop-only for now. Same cutoff as the match-card mobile CSS. */
export const MATCH_PAGE_MOBILE_MAX_PX = 640;

export function isMatchPageMobileViewport() {
  return typeof window !== "undefined" && window.innerWidth <= MATCH_PAGE_MOBILE_MAX_PX;
}
