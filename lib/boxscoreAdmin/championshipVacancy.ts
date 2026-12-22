import type { SupabaseClient } from "@supabase/supabase-js";
import { vacateChampionship } from "@/lib/boxscoreAdmin/championshipSync";
import { getPwbsReignGroupKey } from "@/lib/pwbsChampionshipSlug.js";

export function vacationReasonFromNotes(notes: unknown): string | null {
  const raw = String(notes ?? "").trim();
  if (!raw) return null;
  const prefixed = raw.match(/^Vacated due to:\s*(.+)$/i);
  return (prefixed?.[1] ?? raw).trim() || null;
}

export function buildVacancyMatch(opts: {
  title: string;
  championName: string;
  championSlug: string;
  reason?: string | null;
  order?: number;
}): Record<string, unknown> {
  const title = opts.title.trim();
  const championName = opts.championName.trim();
  const reason = String(opts.reason ?? "").trim();
  return {
    participants: championName,
    result: `${championName} vacated the ${title}${reason ? ` (${reason})` : ""}`,
    method: "Vacated",
    time: "",
    matchType: "Singles Match",
    stipulation: "None",
    customStipulation: "",
    title,
    titleOutcome: "Vacant",
    defendingChampion: opts.championSlug.trim(),
    notes: reason ? `Vacated due to: ${reason}` : "",
    status: "completed",
    cardType: "Undercard",
    isLive: false,
    ...(opts.order != null ? { order: opts.order } : {}),
  };
}

function championshipIdFromTitle(title: string): string | null {
  const key = getPwbsReignGroupKey(title);
  return key || null;
}

export function isVacancyMatch(match: unknown): boolean {
  if (!match || typeof match !== "object") return false;
  const row = match as Record<string, unknown>;
  const outcome = String(row.titleOutcome ?? row.title_outcome ?? "")
    .trim()
    .toLowerCase();
  const method = String(row.method ?? "")
    .trim()
    .toLowerCase();
  return outcome === "vacant" || method === "vacated";
}

function vacancyTitleKey(match: Record<string, unknown>): string {
  const title = String(match.title ?? "").trim();
  return (getPwbsReignGroupKey(title) || title).toLowerCase();
}

function renumberMatches(matches: Record<string, unknown>[]): Record<string, unknown>[] {
  return matches.map((match, index) => ({ ...match, order: index + 1 }));
}

/** Keep one vacancy row per championship, preferring the latest saved row. */
export function dedupeVacancyMatches(matches: unknown[]): Record<string, unknown>[] {
  const rows = (matches ?? []).filter((match): match is Record<string, unknown> => !!match && typeof match === "object");
  const keep = new Set<number>();
  const seen = new Set<string>();
  for (let i = rows.length - 1; i >= 0; i--) {
    if (!isVacancyMatch(rows[i])) continue;
    const key = vacancyTitleKey(rows[i]!);
    if (seen.has(key)) continue;
    seen.add(key);
    keep.add(i);
  }
  return renumberMatches(rows.filter((row, index) => !isVacancyMatch(row) || keep.has(index)));
}

function isTitleVacatedPromo(match: Record<string, unknown>): boolean {
  const matchType = String(match.matchType ?? match.match_type ?? "")
    .trim()
    .toLowerCase();
  const outcome = String(match.promoOutcome ?? match.promo_outcome ?? "").trim();
  return matchType === "promo" && outcome === "Title Vacated";
}

/** Put each vacancy row directly under the Title Vacated promo that records it. */
export function placeVacancyRowsAfterTitleVacatedPromos(matches: unknown[]): Record<string, unknown>[] {
  const rows = (matches ?? []).filter((match): match is Record<string, unknown> => !!match && typeof match === "object");
  const vacancies = rows.filter((row) => isVacancyMatch(row));
  if (vacancies.length === 0) return renumberMatches(rows);

  const withoutVacancies = rows.filter((row) => !isVacancyMatch(row));
  const used = new Set<number>();
  const next: Record<string, unknown>[] = [];
  for (const match of withoutVacancies) {
    next.push(match);
    if (!isTitleVacatedPromo(match)) continue;
    const vacancyIndex = vacancies.findIndex((_, index) => !used.has(index));
    if (vacancyIndex < 0) continue;
    used.add(vacancyIndex);
    next.push(vacancies[vacancyIndex]!);
  }
  vacancies.forEach((vacancy, index) => {
    if (!used.has(index)) next.push(vacancy);
  });
  return renumberMatches(next);
}

/** Replace an existing vacancy for the same title, or append a new one. */
export function upsertVacancyMatch(
  matches: Record<string, unknown>[],
  vacancyMatch: Record<string, unknown>
): Record<string, unknown>[] {
  const key = vacancyTitleKey(vacancyMatch);
  let replaced = false;
  const next: Record<string, unknown>[] = [];
  for (const match of matches) {
    if (isVacancyMatch(match) && vacancyTitleKey(match) === key) {
      if (!replaced) {
        next.push(vacancyMatch);
        replaced = true;
      }
      continue;
    }
    next.push(match);
  }
  if (!replaced) next.push(vacancyMatch);
  return renumberMatches(next);
}

/** Apply every Vacant title outcome on an event card to championship history + snapshot. */
export async function applyVacantTitleOutcomesFromMatches(
  admin: SupabaseClient,
  event: { date?: string | null; name?: string | null },
  matches: unknown[]
): Promise<{ error?: string }> {
  const eventDate = String(event.date ?? "").slice(0, 10);
  if (!eventDate) return {};
  const eventName = String(event.name ?? "").trim() || null;

  for (const raw of matches ?? []) {
    if (!raw || typeof raw !== "object") continue;
    const match = raw as Record<string, unknown>;
    if (!isVacancyMatch(match)) continue;
    const title = String(match.title ?? "").trim();
    if (!title || title === "None") continue;
    const championshipId = championshipIdFromTitle(title);
    if (!championshipId) continue;
    const result = await vacateChampionship(
      admin,
      championshipId,
      eventDate,
      eventName,
      vacationReasonFromNotes(match.notes)
    );
    if (result.error) return result;
  }
  return {};
}
