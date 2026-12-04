import { NextResponse } from "next/server";
import { getAdminClient } from "@/lib/supabase/admin";
import {
  runFullAutopickDraftAtScheduledTime,
  runAutoPickIfExpired,
  getScheduledDraftTimeMs,
  generateDraftOrderForScheduledDraft,
} from "@/lib/leagueDraft";
import { isInBetaAutopickRunWindow } from "@/lib/betaAutopickSchedule";
import { recordSiteIssue } from "@/lib/siteIssues";

const FIFTY_MIN_MS = 50 * 60 * 1000;
const SEVENTY_MIN_MS = 70 * 60 * 1000;

/**
 * GET /api/cron/run-scheduled-drafts
 *
 * 1. "Randomize draft order one hour before": For autopick leagues with draft_order_method
 *    random_one_hour_before (or default), if draft time is in ~50–70 minutes, ensure draft order
 *    exists (generate with service role so all teams get correct slots).
 * 2. Run autopick: When draft time has passed and order exists, run the full draft to completion.
 *
 * Secured by x-cron-secret header; set CRON_SECRET in Netlify env and pass it in the request.
 */
export async function GET(request: Request) {
  const secret = request.headers.get("x-cron-secret");
  const expected = process.env.CRON_SECRET;
  if (!expected || secret !== expected) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (process.env.DISABLE_AUTOPICK_DRAFT === "1" || process.env.DISABLE_AUTOPICK_DRAFT === "true") {
    return NextResponse.json({ ran: 0, orderGenerated: 0, message: "Autopick disabled (DISABLE_AUTOPICK_DRAFT)" });
  }

  const admin = getAdminClient();
  if (!admin) {
    return NextResponse.json(
      { error: "SUPABASE_SERVICE_ROLE_KEY not set" },
      { status: 500 }
    );
  }

  const now = Date.now();

  const scheduledSelect =
    "id, slug, draft_date, draft_time, draft_timezone, draft_type, draft_status, draft_order_method, visibility_type, max_teams";
  let leaguesResult = await admin
    .from("leagues")
    .select(scheduledSelect)
    .eq("draft_type", "autopick")
    .eq("draft_status", "not_started");
  if (leaguesResult.error && /draft_timezone/i.test(leaguesResult.error.message ?? "")) {
    const fallback = await admin
      .from("leagues")
      .select(
        "id, slug, draft_date, draft_time, draft_type, draft_status, draft_order_method, visibility_type, max_teams"
      )
      .eq("draft_type", "autopick")
      .eq("draft_status", "not_started");
    leaguesResult = {
      ...fallback,
      data: fallback.data?.map((row) => ({ ...row, draft_timezone: null })) ?? null,
    } as typeof leaguesResult;
  }
  const leagues = leaguesResult.data;

  if (!leagues?.length) {
    return NextResponse.json({ ran: 0, orderGenerated: 0, message: "No autopick drafts" });
  }

  const { count: autopickInProgressCount } = await admin
    .from("leagues")
    .select("*", { count: "exact", head: true })
    .eq("draft_type", "autopick")
    .eq("draft_status", "in_progress");

  const leagueById = new Map((leagues as { id: string }[]).map((l) => [l.id, l]));

  let orderGenerated = 0;
  const orderErrors: string[] = [];

  for (const league of leagues) {
    if ((league as { visibility_type?: string | null }).visibility_type === "public") {
      const { count: memberCount } = await admin
        .from("league_members")
        .select("*", { count: "exact", head: true })
        .eq("league_id", league.id);
      const teams = memberCount ?? 0;
      if (teams < 3) {
        await admin.from("leagues").update({ public_status: "awaiting_minimum" }).eq("id", league.id);
        continue;
      }
      const cap = (league as { max_teams?: number | null }).max_teams ?? 6;
      await admin
        .from("leagues")
        .update({ public_status: teams >= cap ? "full" : "open" })
        .eq("id", league.id);
    } else {
      // Private: GM sets order via "Set draft order" — do not auto-generate.
      continue;
    }
    const scheduledMs = getScheduledDraftTimeMs(league);
    let inOneHourWindow = false;
    if (scheduledMs != null) {
      const msUntilDraft = scheduledMs - now;
      inOneHourWindow = msUntilDraft >= FIFTY_MIN_MS && msUntilDraft <= SEVENTY_MIN_MS;
    } else if (isInBetaAutopickRunWindow(now)) {
      inOneHourWindow = true;
    }
    if (!inOneHourWindow) continue;

    const method = (league as { draft_order_method?: string }).draft_order_method;
    if (method === "manual_by_gm") continue;
    const { count } = await admin
      .from("league_draft_order")
      .select("*", { count: "exact", head: true })
      .eq("league_id", league.id);
    if (count && count > 0) continue;
    const res = await generateDraftOrderForScheduledDraft(league.id);
    if (res.error) orderErrors.push(`${league.id}: ${res.error}`);
    else orderGenerated += 1;
  }

  const due: { id: string }[] = [];
  for (const league of leagues) {
    // Private leagues: GM begins the draft manually — cron only advances in_progress drafts.
    if ((league as { visibility_type?: string | null }).visibility_type !== "public") {
      continue;
    }
    const scheduledMs = getScheduledDraftTimeMs(league);
    const dueBySchedule = scheduledMs != null && now >= scheduledMs;
    const dueByBeta = scheduledMs == null && isInBetaAutopickRunWindow(now);
    if (!dueBySchedule && !dueByBeta) continue;
    const { count } = await admin
      .from("league_draft_order")
      .select("*", { count: "exact", head: true })
      .eq("league_id", league.id);
    if (count && count > 0) due.push({ id: league.id });
  }

  let ran = 0;
  const errors: string[] = [];
  /** Run at most one new autopick per invocation so heavy drafts do not pile up (ops run one league at a time). */
  const blockingInProgress = (autopickInProgressCount ?? 0) > 0;
  if (due.length > 0 && !blockingInProgress) {
    const dueSorted = [...due].sort((a, b) => {
      const la = leagueById.get(a.id) as { draft_date?: string | null; draft_time?: string | null } | undefined;
      const lb = leagueById.get(b.id) as { draft_date?: string | null; draft_time?: string | null } | undefined;
      const ma = la ? getScheduledDraftTimeMs(la) : null;
      const mb = lb ? getScheduledDraftTimeMs(lb) : null;
      if (ma == null && mb == null) return 0;
      if (ma == null) return 1;
      if (mb == null) return -1;
      return ma - mb;
    });
    const next = dueSorted[0];
    const { data: leagueMeta } = await admin
      .from("leagues")
      .select("visibility_type")
      .eq("id", next.id)
      .maybeSingle();
    if ((leagueMeta as { visibility_type?: string | null } | null)?.visibility_type === "public") {
      await admin.from("leagues").update({ public_status: "active" }).eq("id", next.id);
    }
    const result = await runFullAutopickDraftAtScheduledTime(next.id);
    if (result.didRun) ran += 1;
    if (result.error) {
      errors.push(`${next.id}: ${result.error}`);
      const slug = (leagueById.get(next.id) as { slug?: string } | undefined)?.slug;
      await recordSiteIssue(admin, {
        userId: null,
        path: slug ? `/leagues/${slug}/draft` : "/leagues",
        kind: "draft_stalled",
        section: "Autopick",
        message: result.error,
        digest: null,
      }).catch(() => {});
    }
  }

  const skippedNewStartsBecauseInProgress = blockingInProgress && due.length > 0;

  const { data: inProgressAutopick } = await admin
    .from("leagues")
    .select("id, slug")
    .eq("draft_type", "autopick")
    .eq("draft_status", "in_progress")
    .not("draft_current_pick", "is", null);

  let advancedInProgress = 0;
  for (const row of inProgressAutopick ?? []) {
    const id = (row as { id: string }).id;
    let didWork = false;
    let safety = 0;
    while (safety++ < 8) {
      const r = await runAutoPickIfExpired(id, { skipTimer: true });
      if (r.error) {
        errors.push(`${id} (in_progress): ${r.error}`);
        const slug = (row as { slug?: string }).slug;
        await recordSiteIssue(admin, {
          userId: null,
          path: slug ? `/leagues/${slug}/draft` : "/leagues",
          kind: "draft_stalled",
          section: "Autopick",
          message: r.error,
          digest: null,
        }).catch(() => {});
        break;
      }
      if (!r.didAutoPick) break;
      didWork = true;
    }
    if (didWork) advancedInProgress += 1;
  }

  return NextResponse.json({
    ran,
    due: due.length,
    orderGenerated,
    advancedInProgress,
    skippedNewStartsBecauseInProgress: skippedNewStartsBecauseInProgress || undefined,
    errors: errors.length ? errors : undefined,
    orderErrors: orderErrors.length ? orderErrors : undefined,
  });
}
