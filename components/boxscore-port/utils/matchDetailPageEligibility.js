/**
 * All valid matches should have a dedicated detail route.
 * The detail page itself decides whether to render the enhanced PWBS hero
 * or the standard MatchCard fallback.
 */
export function shouldUseMatchDetailPage(match) {
  if (!match || typeof match !== "object") return false;
  const outcome = String(match.titleOutcome ?? match.title_outcome ?? "").trim().toLowerCase();
  const method = String(match.method ?? "").trim().toLowerCase();
  if (outcome === "vacant" || method === "vacated") return false;
  return true;
}

