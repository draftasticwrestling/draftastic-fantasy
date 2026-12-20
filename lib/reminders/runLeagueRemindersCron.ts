import "server-only";

import { loadNotificationPrefsForUser } from "@/lib/email/recipients";
import { sendRosterSetupReminder } from "@/lib/email/rosterSetupReminder";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  claimReminderSend,
  markReminderSent,
  releaseReminderClaim,
  releaseStaleReminderClaims,
  userReceivedReminderToday,
} from "@/lib/reminders/reminderSends";
import {
  listUnfinishedRosterReminders,
  type UnfinishedRosterReminder,
} from "@/lib/reminders/unfinishedRosterReminders";

const BATCH_LIMIT = 100;
const RECENT_ACTIVITY_MS = 3 * 60 * 60 * 1000;

export type LeagueRemindersCronResult = {
  scanned: number;
  sent: number;
  skipped: number;
  errors: string[];
};

type ProfileGate = {
  is_suspended?: boolean | null;
  suspended_until?: string | null;
  last_activity_at?: string | null;
};

function isSuspended(profile: ProfileGate | null, nowMs: number): boolean {
  if (!profile?.is_suspended) return false;
  const until = profile.suspended_until ? Date.parse(profile.suspended_until) : NaN;
  return !Number.isFinite(until) || until > nowMs;
}

function wasRecentlyActive(profile: ProfileGate | null, nowMs: number): boolean {
  const at = profile?.last_activity_at ? Date.parse(profile.last_activity_at) : NaN;
  return Number.isFinite(at) && nowMs - at < RECENT_ACTIVITY_MS;
}

async function loadProfileGate(
  admin: NonNullable<ReturnType<typeof getAdminClient>>,
  userId: string
): Promise<ProfileGate | null> {
  const { data, error } = await admin
    .from("profiles")
    .select("is_suspended, suspended_until, last_activity_at")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as ProfileGate | null) ?? null;
}

async function deliverUnfinishedRoster(
  admin: NonNullable<ReturnType<typeof getAdminClient>>,
  reminder: UnfinishedRosterReminder,
  nowMs: number
): Promise<"sent" | "skipped"> {
  const profile = await loadProfileGate(admin, reminder.userId);
  if (isSuspended(profile, nowMs)) return "skipped";
  if (wasRecentlyActive(profile, nowMs)) return "skipped";
  if (await userReceivedReminderToday(admin, reminder.userId)) return "skipped";
  const prefs = await loadNotificationPrefsForUser(reminder.userId);
  if (!prefs.notify_roster_setup) return "skipped";

  const claim = await claimReminderSend(admin, reminder);
  if (!claim.ok) {
    if (claim.reason === "already_claimed") return "skipped";
    throw new Error(claim.error ?? "Could not claim reminder.");
  }

  const sent = await sendRosterSetupReminder({
    userId: reminder.userId,
    leagueName: reminder.leagueName,
    setupPath: reminder.setupPath,
    showDay: reminder.showDay,
  });
  if (!sent) {
    const released = await releaseReminderClaim(admin, claim.id);
    if (released) throw new Error(released);
    return "skipped";
  }

  const marked = await markReminderSent(admin, claim.id);
  if (marked) throw new Error(marked);
  return "sent";
}

export async function runLeagueRemindersCron(): Promise<LeagueRemindersCronResult> {
  const admin = getAdminClient();
  if (!admin) {
    return { scanned: 0, sent: 0, skipped: 0, errors: ["Admin client unavailable."] };
  }

  const { error: logErr } = await admin.from("reminder_sends").select("id").limit(1);
  if (logErr) {
    return { scanned: 0, sent: 0, skipped: 0, errors: [logErr.message] };
  }

  const staleErr = await releaseStaleReminderClaims(admin);
  if (staleErr) {
    return { scanned: 0, sent: 0, skipped: 0, errors: [staleErr] };
  }

  let due: UnfinishedRosterReminder[] = [];
  try {
    due = (await listUnfinishedRosterReminders(admin)).slice(0, BATCH_LIMIT);
  } catch (err) {
    return {
      scanned: 0,
      sent: 0,
      skipped: 0,
      errors: [err instanceof Error ? err.message : "Could not list unfinished rosters."],
    };
  }

  const nowMs = Date.now();
  let sent = 0;
  let skipped = 0;
  const errors: string[] = [];

  for (const reminder of due) {
    try {
      const outcome = await deliverUnfinishedRoster(admin, reminder, nowMs);
      if (outcome === "sent") sent += 1;
      else skipped += 1;
    } catch (err) {
      skipped += 1;
      errors.push(err instanceof Error ? err.message : "Reminder send failed.");
    }
  }

  return { scanned: due.length, sent, skipped, errors };
}
