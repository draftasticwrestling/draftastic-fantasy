import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";

import type { DueReminder } from "@/lib/reminders/reminderKeys";

const STALE_PENDING_MS = 30 * 60 * 1000;

export type ReminderClaim =
  | { ok: true; id: string }
  | { ok: false; reason: "already_claimed" | "error"; error?: string };

function isUniqueViolation(error: { code?: string; message?: string } | null): boolean {
  if (!error) return false;
  if (error.code === "23505") return true;
  return /duplicate key|reminder_sends_once/i.test(error.message ?? "");
}

/** Drop claims left pending by a crashed run, so the next hour can retry. */
export async function releaseStaleReminderClaims(admin: SupabaseClient): Promise<string | null> {
  const cutoff = new Date(Date.now() - STALE_PENDING_MS).toISOString();
  const { error } = await admin
    .from("reminder_sends")
    .delete()
    .eq("status", "pending")
    .lt("claimed_at", cutoff);
  return error?.message ?? null;
}

/**
 * Insert a pending row before sending. A unique collision means another run already claimed
 * this user, reminder, league, and period.
 */
export async function claimReminderSend(
  admin: SupabaseClient,
  reminder: DueReminder
): Promise<ReminderClaim> {
  const { data, error } = await admin
    .from("reminder_sends")
    .insert({
      user_id: reminder.userId,
      league_id: reminder.leagueId,
      reminder_key: reminder.reminderKey,
      period_key: reminder.periodKey,
      status: "pending",
    })
    .select("id")
    .maybeSingle();

  if (isUniqueViolation(error)) return { ok: false, reason: "already_claimed" };
  if (error || !data?.id) {
    return { ok: false, reason: "error", error: error?.message ?? "Claim insert returned no id." };
  }
  return { ok: true, id: data.id as string };
}

export async function markReminderSent(admin: SupabaseClient, claimId: string): Promise<string | null> {
  const { error } = await admin
    .from("reminder_sends")
    .update({ status: "sent", sent_at: new Date().toISOString() })
    .eq("id", claimId)
    .eq("status", "pending");
  return error?.message ?? null;
}

/** Remove a pending claim after a failed send so the next run can try again. */
export async function releaseReminderClaim(admin: SupabaseClient, claimId: string): Promise<string | null> {
  const { error } = await admin.from("reminder_sends").delete().eq("id", claimId).eq("status", "pending");
  return error?.message ?? null;
}

/** True when this user already received a reminder email in the last 24 hours. */
export async function userReceivedReminderToday(
  admin: SupabaseClient,
  userId: string
): Promise<boolean> {
  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("reminder_sends")
    .select("id")
    .eq("user_id", userId)
    .eq("status", "sent")
    .gte("sent_at", since)
    .limit(1);
  if (error) throw new Error(error.message);
  return (data ?? []).length > 0;
}
