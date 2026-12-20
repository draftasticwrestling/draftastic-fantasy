import { NextResponse } from "next/server";
import { runLeagueRemindersCron } from "@/lib/reminders/runLeagueRemindersCron";

/** Hourly league reminder emails. Due reminders are claimed in reminder_sends before send. */
export async function GET(request: Request) {
  const secret = request.headers.get("x-cron-secret");
  const expected = process.env.CRON_SECRET;
  if (!expected || secret !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await runLeagueRemindersCron();
  const ok = result.errors.length === 0;
  return NextResponse.json({ ok, ...result }, { status: ok ? 200 : 500 });
}
