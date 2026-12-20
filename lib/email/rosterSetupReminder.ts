import "server-only";

import { emailButton, emailLayout } from "@/lib/email/layout";
import { resolveUserEmailTarget } from "@/lib/email/recipients";
import { escapeHtml, isEmailConfigured, sendTransactionalEmail } from "@/lib/email/sendEmail";
import { absoluteUrl } from "@/lib/sitePublicOrigin";

export type RosterSetupReminderEmail = {
  userId: string;
  leagueName: string;
  setupPath: string;
  showDay: boolean;
};

/** Reminder to finish a public-league roster. Returns true only when Resend accepts the message. */
export async function sendRosterSetupReminder(email: RosterSetupReminderEmail): Promise<boolean> {
  if (!isEmailConfigured()) return false;

  const target = await resolveUserEmailTarget(email.userId);
  if (!target?.email) return false;
  if (!target.prefs.notify_roster_setup) return false;

  const league = escapeHtml(email.leagueName.trim() || "your league");
  const setupUrl = absoluteUrl(email.setupPath);
  const greeting = target.displayName ? `Hi ${escapeHtml(target.displayName)},` : "Hi,";

  const subject = email.showDay
    ? `${email.leagueName.trim() || "Your league"} scores today, and your roster is still open`
    : `Finish your roster in ${email.leagueName.trim() || "your league"}`;
  const preheader = email.showDay
    ? "Finish setup before tonight’s show."
    : "Your faction is in. The roster is not set yet.";
  const body = email.showDay
    ? `Raw is today, and your roster in <strong>${league}</strong> is still unfinished. Finish setup so those points count for your faction.`
    : `You joined <strong>${league}</strong>, but your roster is not finished yet. Build it before the first scored show so your wrestlers can earn points.`;

  const html = emailLayout({
    preheader,
    bodyHtml: `
      <p style="font-size:16px;line-height:1.5;">${greeting}</p>
      <p style="font-size:16px;line-height:1.5;">${body}</p>
      ${emailButton(setupUrl, "Finish roster")}
    `,
  });

  const result = await sendTransactionalEmail({
    to: target.email,
    subject,
    html,
  });
  if (!result.ok) {
    console.warn("[email] roster setup reminder failed:", email.userId, result.error);
    return false;
  }
  return true;
}
