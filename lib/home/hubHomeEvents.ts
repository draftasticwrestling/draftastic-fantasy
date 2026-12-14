/**
 * Home hub “The latest”: fetches spotlight / today / completed rows; ordering uses `lib/home/hubLatestSchedule`.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

import { getEventShowType } from "@/lib/boxscore/eventShowHeader";
import { classifyEventType, EVENT_TYPES, isNxtBrandEventType } from "@/lib/scoring/parsers/eventClassifier.js";

export type HubPreviewEventRow = {
  id: string;
  name: string | null;
  date: string | null;
  location: string | null;
  matches: unknown;
  status?: string | null;
  broadcast_start_ts?: string | null;
};

/** Calendar YYYY-MM-DD in America/New_York (WWE domestic air times). */
export function getTodayTomorrowYmdET(): { today: string; tomorrow: string } {
  const et = new Date(new Date().toLocaleString("en-US", { timeZone: "America/New_York" }));
  const y = et.getFullYear();
  const m = String(et.getMonth() + 1).padStart(2, "0");
  const d = String(et.getDate()).padStart(2, "0");
  const today = `${y}-${m}-${d}`;
  const t2 = new Date(et);
  t2.setDate(t2.getDate() + 1);
  const y2 = t2.getFullYear();
  const m2 = String(t2.getMonth() + 1).padStart(2, "0");
  const d2 = String(t2.getDate()).padStart(2, "0");
  const tomorrow = `${y2}-${m2}-${d2}`;
  return { today, tomorrow };
}

/** Pre-show card only: not completed and not live (live uses scored preview elsewhere). */
function isUpcomingSpotlightStatus(status: string | null | undefined): boolean {
  const s = (status || "").toLowerCase().trim();
  if (s === "completed" || s === "live") return false;
  return true;
}

export type HubUpcomingSpotlight = HubPreviewEventRow & {
  whenLabel: "Tonight" | "Tomorrow" | "Upcoming";
};

function whenLabelForDate(date: string | null, today: string, tomorrow: string): "Tonight" | "Tomorrow" | "Upcoming" {
  if (date === today) return "Tonight";
  if (date === tomorrow) return "Tomorrow";
  return "Upcoming";
}

function notExcluded(id: string | undefined, excludeEventId: string | null | undefined): boolean {
  if (!excludeEventId || !id) return true;
  return id !== excludeEventId;
}

/**
 * Main-roster premium events lead a shared night. NXT premium events follow them,
 * then weekly television. Name is only a tiebreaker inside the same group.
 */
function compareUpcomingFeedPriority(a: HubPreviewEventRow, b: HubPreviewEventRow): number {
  const rank = upcomingFeedRank(a) - upcomingFeedRank(b);
  if (rank !== 0) return rank;
  return (a.name || "").localeCompare(b.name || "");
}

function upcomingFeedRank(event: HubPreviewEventRow): number {
  const typed = classifyEventType(event.name ?? "", event.id ?? "");
  if (typed === EVENT_TYPES.JOHN_CENA_CLASSIC) return 2;
  const show = getEventShowType(event);
  const nxt = isNxtBrandEventType(typed);
  if (show === "ple" && !nxt) return 0;
  if (show === "ple") return 1;
  if (show === "raw" || show === "smackdown") return 2;
  return 3;
}

/**
 * Upcoming cards for home “The latest”: every non-completed show on the next date,
 * so two premium events on the same night both appear. Main-roster PLEs come first.
 * Includes events with no matches yet (card shows “No matches announced yet” in UI).
 * @param excludeEventId — e.g. the live / “today’s show” card so the same event is not shown twice.
 */
export async function fetchHubUpcomingSpotlights(
  supabase: SupabaseClient,
  excludeEventId?: string | null
): Promise<HubUpcomingSpotlight[]> {
  const { today, tomorrow } = getTodayTomorrowYmdET();

  const { data, error } = await supabase
    .from("events")
    .select("id, name, date, location, matches, status, broadcast_start_ts")
    .gte("date", today)
    .order("date", { ascending: true })
    .limit(40);

  if (error || !data?.length) return [];

  const candidates = (data as HubPreviewEventRow[]).filter(
    (e) => notExcluded(e.id, excludeEventId) && isUpcomingSpotlightStatus(e.status) && e.date
  );
  if (!candidates.length) return [];

  const nextDate = candidates.reduce((min, event) => ((event.date || "") < min ? event.date || min : min), candidates[0].date || "");
  if (!nextDate) return [];

  return candidates
    .filter((event) => event.date === nextDate)
    .sort(compareUpcomingFeedPriority)
    .map((event) => ({ ...event, whenLabel: whenLabelForDate(event.date, today, tomorrow) }));
}

/** Recent completed events with full row payload for hub previews (most recent first). */
export async function fetchHubRecentCompleted(
  supabase: SupabaseClient,
  limit: number,
  excludeId?: string | null
): Promise<HubPreviewEventRow[]> {
  const { data, error } = await supabase
    .from("events")
    .select("id, name, date, location, matches, status, broadcast_start_ts")
    .eq("status", "completed")
    .order("date", { ascending: false })
    .limit(limit + (excludeId ? 2 : 0));

  if (error || !data) return [];
  let rows = data as HubPreviewEventRow[];
  if (excludeId) {
    rows = rows.filter((e) => e.id !== excludeId);
  }
  return rows.slice(0, limit);
}

/**
 * Primary card for **America/New_York calendar “today”**: any non-completed event on that date.
 * If several exist, prefers `status = live`, then name order. Null when no show that day (hub uses article-first layout).
 */
export async function fetchHubTodayPrimaryEvent(supabase: SupabaseClient): Promise<HubPreviewEventRow | null> {
  const { today } = getTodayTomorrowYmdET();
  const { data: rows, error } = await supabase
    .from("events")
    .select("id, name, date, location, matches, status, broadcast_start_ts")
    .eq("date", today)
    .neq("status", "completed");

  if (error || !rows?.length) return null;
  const list = rows as HubPreviewEventRow[];
  list.sort((a, b) => {
    const liveA = (a.status || "").toLowerCase().trim() === "live" ? 1 : 0;
    const liveB = (b.status || "").toLowerCase().trim() === "live" ? 1 : 0;
    if (liveA !== liveB) return liveB - liveA;
    return (a.name || "").localeCompare(b.name || "");
  });
  return list[0];
}
