import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminClient } from "@/lib/supabase/admin";
import { isRoutineUserMessage, isSiteIssueKind, type SiteIssueKind } from "@/lib/siteIssueKinds";

export const SITE_ISSUE_EVENT = "site.issue";

export type SiteIssueReport = {
  id: string;
  occurredAt: string;
  userId: string | null;
  path: string;
  kind: SiteIssueKind;
  message: string | null;
  digest: string | null;
  section: string | null;
};

type IssueRow = {
  id: string;
  occurred_at: string;
  user_id: string | null;
  path: string | null;
  metadata: { kind?: string; message?: string | null; digest?: string | null; section?: string | null } | null;
};

export async function recordSiteIssue(
  admin: SupabaseClient,
  input: {
    userId: string | null;
    path: string;
    kind: SiteIssueKind;
    message: string | null;
    digest: string | null;
    section?: string | null;
  }
): Promise<void> {
  const path = input.path.split("?")[0]?.slice(0, 300) || "/";
  if (!path.startsWith("/") || path.startsWith("/api/") || path.startsWith("/internal-admin")) return;
  const message = input.message?.replace(/\s+/g, " ").trim().slice(0, 400) || null;
  if ((input.kind === "action_failed" || input.kind === "draft_stalled") && isRoutineUserMessage(message ?? "")) return;
  const section = input.section?.replace(/\s+/g, " ").trim().slice(0, 80) || null;
  await admin.from("engagement_events").insert({
    event_name: SITE_ISSUE_EVENT,
    user_id: input.userId,
    league_id: null,
    season_slug: null,
    path,
    metadata: {
      kind: input.kind,
      message,
      digest: input.digest,
      section,
    },
    occurred_at: new Date().toISOString(),
  });
}

export async function listSiteIssues(
  admin: SupabaseClient,
  sinceIso: string,
  limit = 500
): Promise<{ rows: SiteIssueReport[]; error: string | null }> {
  const { data, error } = await admin
    .from("engagement_events")
    .select("id, occurred_at, user_id, path, metadata")
    .eq("event_name", SITE_ISSUE_EVENT)
    .gte("occurred_at", sinceIso)
    .order("occurred_at", { ascending: false })
    .limit(limit);
  if (error) return { rows: [], error: error.message };
  const rows: SiteIssueReport[] = [];
  for (const raw of (data ?? []) as IssueRow[]) {
    const kind = raw.metadata?.kind;
    if (!isSiteIssueKind(kind)) continue;
    rows.push({
      id: raw.id,
      occurredAt: raw.occurred_at,
      userId: raw.user_id,
      path: raw.path || "/",
      kind,
      message: raw.metadata?.message?.trim() || null,
      digest: raw.metadata?.digest?.trim() || null,
      section: raw.metadata?.section?.trim() || null,
    });
  }
  return { rows, error: null };
}

export async function recordSiteIssueSafely(input: {
  userId?: string | null;
  path: string;
  kind: SiteIssueKind;
  message: string | null;
  section?: string | null;
}): Promise<void> {
  const admin = getAdminClient();
  if (!admin) return;
  try {
    await recordSiteIssue(admin, {
      userId: input.userId ?? null,
      path: input.path,
      kind: input.kind,
      message: input.message,
      digest: null,
      section: input.section,
    });
  } catch (err) {
    console.error("[site-issues] failed to record", err);
  }
}
