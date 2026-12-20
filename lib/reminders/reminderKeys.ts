/** Stable keys stored in reminder_sends.reminder_key. */
export const REMINDER_KEYS = [
  "roster_unfinished",
  "first_show",
  "monday_preview",
  "week_result",
  "lineup_lock",
] as const;

export type ReminderKey = (typeof REMINDER_KEYS)[number];

export type DueReminder = {
  userId: string;
  leagueId: string | null;
  reminderKey: ReminderKey;
  periodKey: string;
};
