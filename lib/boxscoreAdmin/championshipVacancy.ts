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
    isLive: false,
    ...(opts.order != null ? { order: opts.order } : {}),
  };
}

function championshipIdFromTitle(title: string): string | null {
  const key = getPwbsReignGroupKey(title);
  return key || null;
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
    const outcome = String(match.titleOutcome ?? "").trim().toLowerCase();
    if (outcome !== "vacant") continue;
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
