import type { SupabaseClient } from "@supabase/supabase-js";
import { PARTNER_SUBSTITUTION_EVENT_LABEL } from "@/lib/championshipPartnerSubstitution";
import { INTERIM_CHAMPION_EVENT_LABEL } from "@/lib/championshipReignKind";

export function computeDaysHeld(dateWon: string, dateLost: string | null): number | null {
  if (!dateWon || !dateLost) return null;
  const start = new Date(dateWon);
  const end = new Date(dateLost);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
  const diff = Math.round((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
  return diff >= 0 ? diff : null;
}

type HistoryRow = {
  id: string | number;
  championship_id: string;
  champion?: string | null;
  champion_slug?: string | null;
  previous_champion?: string | null;
  previous_champion_slug?: string | null;
  date_won?: string | null;
  date_lost?: string | null;
  event_name?: string | null;
  event_lost?: string | null;
  days_held?: number | null;
  reign_kind?: string | null;
};

export function isVacantChampionLabel(value: string | null | undefined): boolean {
  const s = String(value ?? "").trim().toLowerCase();
  return s === "" || s === "vacant";
}

function isOpenReign(row: HistoryRow): boolean {
  return row.date_lost == null || String(row.date_lost).trim() === "";
}

function sortByDateWonDesc(rows: HistoryRow[]): HistoryRow[] {
  return [...rows].sort((a, b) => String(b.date_won ?? "").localeCompare(String(a.date_won ?? "")));
}

function pickSyncSourceRow(rows: HistoryRow[]): { latest: HistoryRow; prev: HistoryRow | null } | null {
  const open = rows.filter(isOpenReign);
  if (open.length === 0) return null;
  const interimOpen = open.filter(
    (r) => String(r.reign_kind ?? "").trim().toLowerCase() === "interim"
  );
  const preferredPool = interimOpen.length > 0 ? interimOpen : open;
  const latest = sortByDateWonDesc(preferredPool)[0]!;
  const rest = rows.filter((r) => r.id !== latest.id);
  const prev = sortByDateWonDesc(rest)[0] ?? null;
  return { latest, prev };
}

function lastClosedReign(rows: HistoryRow[]): HistoryRow | null {
  return sortByDateWonDesc(rows.filter((r) => !isOpenReign(r)))[0] ?? null;
}

async function updateChampionshipSnapshot(
  admin: SupabaseClient,
  championshipId: string,
  payload: Record<string, unknown>
): Promise<{ error?: string }> {
  const { error } = await admin.from("championships").update(payload).eq("id", championshipId);
  if (!error) return {};
  if (/vacation_reason/i.test(error.message) && "vacation_reason" in payload) {
    const { vacation_reason: _ignored, ...withoutReason } = payload;
    const retry = await admin.from("championships").update(withoutReason).eq("id", championshipId);
    if (retry.error) return { error: retry.error.message };
    return {};
  }
  return { error: error.message };
}

function vacantSnapshotPayload(rows: HistoryRow[], vacationReason?: string | null): Record<string, unknown> {
  const last = lastClosedReign(rows);
  return {
    current_champion: null,
    current_champion_slug: null,
    previous_champion: last?.champion ?? null,
    previous_champion_slug: last?.champion_slug ?? null,
    date_won: last?.date_lost ?? last?.date_won ?? null,
    event_name: last?.event_lost ?? last?.event_name ?? null,
    ...(vacationReason !== undefined
      ? { vacation_reason: vacationReason?.trim() ? vacationReason.trim() : null }
      : {}),
  };
}

function occupiedSnapshotPayload(latest: HistoryRow, prev: HistoryRow | null): Record<string, unknown> {
  return {
    current_champion: latest.champion ?? null,
    current_champion_slug: latest.champion_slug ?? null,
    previous_champion: latest.previous_champion ?? prev?.champion ?? null,
    previous_champion_slug: latest.previous_champion_slug ?? prev?.champion_slug ?? null,
    date_won: latest.date_won ?? null,
    event_name: latest.event_name ?? null,
    vacation_reason: null,
  };
}

/** Mirror PWBS: copy preferred open reign into `championships` current-champion fields. */
export async function syncChampionshipFromHistory(
  admin: SupabaseClient,
  championshipId: string
): Promise<{ error?: string }> {
  const { data: rows, error: historyError } = await admin
    .from("championship_history")
    .select(
      "id,championship_id,champion,champion_slug,previous_champion,previous_champion_slug,date_won,date_lost,event_name,event_lost,reign_kind"
    )
    .eq("championship_id", championshipId)
    .order("date_won", { ascending: false });
  if (historyError) {
    // Older DBs without reign_kind: retry without the column.
    if (/reign_kind/i.test(historyError.message)) {
      const fallback = await admin
        .from("championship_history")
        .select(
          "id,championship_id,champion,champion_slug,previous_champion,previous_champion_slug,date_won,date_lost,event_name,event_lost"
        )
        .eq("championship_id", championshipId)
        .order("date_won", { ascending: false });
      if (fallback.error) return { error: fallback.error.message };
      if (!fallback.data?.length) return {};
      const fallbackRows = fallback.data as HistoryRow[];
      const picked = pickSyncSourceRow(fallbackRows);
      return updateChampionshipSnapshot(
        admin,
        championshipId,
        picked ? occupiedSnapshotPayload(picked.latest, picked.prev) : vacantSnapshotPayload(fallbackRows)
      );
    }
    return { error: historyError.message };
  }
  if (!rows?.length) return {};

  const historyRows = rows as HistoryRow[];
  const picked = pickSyncSourceRow(historyRows);
  return updateChampionshipSnapshot(
    admin,
    championshipId,
    picked ? occupiedSnapshotPayload(picked.latest, picked.prev) : vacantSnapshotPayload(historyRows)
  );
}

/**
 * Close every open reign so the title is vacant. Does not insert a VACANT history row.
 */
export async function closeOpenReignsForVacancy(
  admin: SupabaseClient,
  championshipId: string,
  vacancyDate: string,
  vacancyEvent: string | null
): Promise<{ error?: string }> {
  const { data: rows, error } = await admin
    .from("championship_history")
    .select("id,champion,date_won,date_lost,reign_kind")
    .eq("championship_id", championshipId)
    .order("date_won", { ascending: false });
  if (error) return { error: error.message };

  const vacancyYmd = String(vacancyDate).slice(0, 10);
  const openRows = ((rows ?? []) as HistoryRow[]).filter(isOpenReign);
  for (const prev of openRows) {
    const won = String(prev.date_won ?? "").slice(0, 10);
    if (won && vacancyYmd && won > vacancyYmd) continue;
    const daysHeld = computeDaysHeld(String(prev.date_won ?? ""), vacancyYmd);
    const { error: updateErr } = await admin
      .from("championship_history")
      .update({
        date_lost: vacancyYmd,
        event_lost: vacancyEvent,
        days_held: daysHeld,
        reign_kind: null,
      })
      .eq("id", prev.id);
    if (updateErr) {
      if (/reign_kind/i.test(updateErr.message)) {
        const retry = await admin
          .from("championship_history")
          .update({
            date_lost: vacancyYmd,
            event_lost: vacancyEvent,
            days_held: daysHeld,
          })
          .eq("id", prev.id);
        if (retry.error) return { error: retry.error.message };
      } else {
        return { error: updateErr.message };
      }
    }
  }
  return {};
}

/** Close the current reign (if still open) and mark the championship snapshot vacant. */
export async function vacateChampionship(
  admin: SupabaseClient,
  championshipId: string,
  vacancyDate: string,
  vacancyEvent: string | null,
  vacationReason?: string | null
): Promise<{ error?: string }> {
  const closeResult = await closeOpenReignsForVacancy(admin, championshipId, vacancyDate, vacancyEvent);
  if (closeResult.error) return closeResult;

  const { data: rows, error: historyError } = await admin
    .from("championship_history")
    .select(
      "id,championship_id,champion,champion_slug,previous_champion,previous_champion_slug,date_won,date_lost,event_name,event_lost,reign_kind"
    )
    .eq("championship_id", championshipId)
    .order("date_won", { ascending: false });
  if (historyError) {
    if (/event_lost|reign_kind/i.test(historyError.message)) {
      const fallback = await admin
        .from("championship_history")
        .select(
          "id,championship_id,champion,champion_slug,previous_champion,previous_champion_slug,date_won,date_lost,event_name,event_lost"
        )
        .eq("championship_id", championshipId)
        .order("date_won", { ascending: false });
      if (fallback.error) return { error: fallback.error.message };
      return updateChampionshipSnapshot(
        admin,
        championshipId,
        vacantSnapshotPayload((fallback.data ?? []) as HistoryRow[], vacationReason)
      );
    }
    return { error: historyError.message };
  }

  const historyRows = (rows ?? []) as HistoryRow[];
  if (historyRows.some(isOpenReign)) {
    return { error: "Could not close the current reign, so the title was not vacated." };
  }
  return updateChampionshipSnapshot(
    admin,
    championshipId,
    vacantSnapshotPayload(historyRows, vacationReason)
  );
}

/**
 * When recording a title change, close every open reign that isn't the incoming
 * champion+date (leftover open duplicates from prior double-submits included).
 */
export async function closeOpenReignForTitleChange(
  admin: SupabaseClient,
  championshipId: string,
  newDateWon: string,
  newEventWon: string | null,
  newChampion?: string | null
): Promise<{ error?: string }> {
  const { data: rows, error } = await admin
    .from("championship_history")
    .select("id,champion,date_won,date_lost")
    .eq("championship_id", championshipId)
    .order("date_won", { ascending: false });
  if (error) return { error: error.message };

  const openRows = ((rows ?? []) as HistoryRow[]).filter(isOpenReign);
  const newChampKey = String(newChampion ?? "")
    .trim()
    .toLowerCase();
  const newDateKey = String(newDateWon).slice(0, 10);

  for (const prev of openRows) {
    const sameChampion =
      newChampKey !== "" &&
      String(prev.champion ?? "")
        .trim()
        .toLowerCase() === newChampKey;
    const sameDate = String(prev.date_won ?? "").slice(0, 10) === newDateKey;
    if (sameChampion && sameDate) continue;

    const daysHeld = computeDaysHeld(String(prev.date_won ?? ""), newDateWon);
    const { error: updateErr } = await admin
      .from("championship_history")
      .update({
        date_lost: newDateWon,
        event_lost: newEventWon,
        days_held: daysHeld,
        reign_kind: null,
      })
      .eq("id", prev.id);
    if (updateErr) {
      if (/reign_kind/i.test(updateErr.message)) {
        const retry = await admin
          .from("championship_history")
          .update({
            date_lost: newDateWon,
            event_lost: newEventWon,
            days_held: daysHeld,
          })
          .eq("id", prev.id);
        if (retry.error) return { error: retry.error.message };
      } else {
        return { error: updateErr.message };
      }
    }
  }
  return {};
}

/**
 * Mark every currently open reign as inactive_injured (leave date_lost null)
 * so an interim champion can be inserted alongside them.
 */
export async function markOpenReignsInactiveInjured(
  admin: SupabaseClient,
  championshipId: string
): Promise<{ error?: string }> {
  const { data: rows, error } = await admin
    .from("championship_history")
    .select("id,date_lost,reign_kind")
    .eq("championship_id", championshipId);
  if (error) {
    if (/reign_kind/i.test(error.message)) {
      return { error: "Run supabase/championship_history_reign_kind.sql before recording interim champions." };
    }
    return { error: error.message };
  }

  const openRows = ((rows ?? []) as HistoryRow[]).filter(isOpenReign);
  for (const row of openRows) {
    const { error: updateErr } = await admin
      .from("championship_history")
      .update({ reign_kind: "inactive_injured" })
      .eq("id", row.id);
    if (updateErr) return { error: updateErr.message };
  }
  return {};
}

/**
 * Close every open reign except the sole champion (matched by name), clear their reign_kind.
 * Used when resolving an interim period back to a single champion.
 */
export async function resolveInterimToSoleChampion(
  admin: SupabaseClient,
  championshipId: string,
  soleChampion: string,
  resolveDate: string,
  resolveEvent: string | null
): Promise<{ error?: string }> {
  const soleKey = soleChampion.trim().toLowerCase();
  if (!soleKey) return { error: "Sole champion is required." };

  const { data: rows, error } = await admin
    .from("championship_history")
    .select("id,champion,date_won,date_lost,reign_kind")
    .eq("championship_id", championshipId)
    .order("date_won", { ascending: false });
  if (error) {
    if (/reign_kind/i.test(error.message)) {
      return { error: "Run supabase/championship_history_reign_kind.sql before resolving interim champions." };
    }
    return { error: error.message };
  }

  const openRows = ((rows ?? []) as HistoryRow[]).filter(isOpenReign);
  const survivor = openRows.find(
    (r) =>
      String(r.champion ?? "")
        .trim()
        .toLowerCase() === soleKey
  );
  if (!survivor) {
    return {
      error: `No open reign found for "${soleChampion}". Enter the exact champion name of the surviving open reign.`,
    };
  }

  for (const row of openRows) {
    if (row.id === survivor.id) {
      const { error: clearErr } = await admin
        .from("championship_history")
        .update({ reign_kind: null })
        .eq("id", row.id);
      if (clearErr) return { error: clearErr.message };
      continue;
    }
    const daysHeld = computeDaysHeld(String(row.date_won ?? ""), resolveDate);
    const { error: updateErr } = await admin
      .from("championship_history")
      .update({
        date_lost: resolveDate,
        event_lost: resolveEvent,
        days_held: daysHeld,
        reign_kind: null,
      })
      .eq("id", row.id);
    if (updateErr) return { error: updateErr.message };
  }
  return {};
}

/**
 * Close every open reign when a tag partner is replaced.
 */
export async function closeOpenReignForPartnerSubstitution(
  admin: SupabaseClient,
  championshipId: string,
  substitutionDate: string
): Promise<{ error?: string }> {
  const { data: rows, error } = await admin
    .from("championship_history")
    .select("id,date_won,date_lost")
    .eq("championship_id", championshipId)
    .order("date_won", { ascending: false });
  if (error) return { error: error.message };

  const openRows = ((rows ?? []) as HistoryRow[]).filter(isOpenReign);
  for (const prev of openRows) {
    const daysHeld = computeDaysHeld(String(prev.date_won ?? ""), substitutionDate);
    const { error: updateErr } = await admin
      .from("championship_history")
      .update({
        date_lost: substitutionDate,
        event_lost: PARTNER_SUBSTITUTION_EVENT_LABEL,
        days_held: daysHeld,
      })
      .eq("id", prev.id);
    if (updateErr) return { error: updateErr.message };
  }
  return {};
}

/**
 * Keep the oldest row for each (champion, date_won) pair; delete the rest.
 * Heals duplicates left by React Strict Mode double-invoking server actions in dev.
 */
export async function dedupeChampionshipHistory(
  admin: SupabaseClient,
  championshipId: string
): Promise<{ error?: string; removed?: number }> {
  const { data: rows, error } = await admin
    .from("championship_history")
    .select("id,champion,date_won")
    .eq("championship_id", championshipId)
    .order("id", { ascending: true });
  if (error) return { error: error.message };

  const keepByKey = new Map<string, string | number>();
  const removeIds: Array<string | number> = [];
  for (const row of (rows ?? []) as HistoryRow[]) {
    const key = `${String(row.champion ?? "")
      .trim()
      .toLowerCase()}|${String(row.date_won ?? "").slice(0, 10)}`;
    if (!keepByKey.has(key)) {
      keepByKey.set(key, row.id);
    } else {
      removeIds.push(row.id);
    }
  }
  if (removeIds.length === 0) return { removed: 0 };

  const { error: delErr } = await admin.from("championship_history").delete().in("id", removeIds);
  if (delErr) return { error: delErr.message };
  return { removed: removeIds.length };
}

export { INTERIM_CHAMPION_EVENT_LABEL };
