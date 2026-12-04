import { NextResponse } from "next/server";
import { getServerAuth } from "@/lib/supabase/serverAuth";
import { getAdminClient } from "@/lib/supabase/admin";
import { isSiteIssueKind } from "@/lib/siteIssueKinds";
import { recordSiteIssue } from "@/lib/siteIssues";

function cleanPath(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw.split("?")[0]?.slice(0, 300) || "/";
}

function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim().slice(0, max);
  return text || null;
}

export async function POST(request: Request) {
  const admin = getAdminClient();
  if (!admin) return NextResponse.json({ ok: true });

  const body = (await request.json().catch(() => ({}))) as {
    kind?: string;
    path?: string;
    message?: string;
    digest?: string;
    section?: string;
  };
  if (!isSiteIssueKind(body.kind)) return NextResponse.json({ ok: true });

  const { user } = await getServerAuth();
  try {
    await recordSiteIssue(admin, {
      userId: user?.id ?? null,
      path: cleanPath(body.path),
      kind: body.kind,
      message: cleanText(body.message, 400),
      digest: cleanText(body.digest, 80),
      section: cleanText(body.section, 80),
    });
  } catch (err) {
    console.error("[site-issues] failed to record", err);
  }
  return NextResponse.json({ ok: true });
}
