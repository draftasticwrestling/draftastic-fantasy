"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { isRoutineUserMessage, isSiteIssueKind, type SiteIssueKind } from "@/lib/siteIssueKinds";

const recent = new Map<string, number>();

function currentPath(): string {
  if (typeof window === "undefined") return "/";
  return window.location.pathname || "/";
}

/** Tell site admin that this visitor is looking at an error screen. */
export function reportSiteIssue(input: {
  kind: SiteIssueKind;
  path?: string;
  message?: string;
  digest?: string;
  section?: string;
}): void {
  if (!isSiteIssueKind(input.kind)) return;
  const path = (input.path || currentPath()).split("?")[0] || "/";
  if (!path.startsWith("/") || path.startsWith("/api/") || path.startsWith("/internal-admin")) return;
  const message = (input.message ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
  if ((input.kind === "action_failed" || input.kind === "draft_stalled") && isRoutineUserMessage(message)) return;
  const digest = (input.digest ?? "").trim().slice(0, 80);
  const section = (input.section ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
  const key = `${input.kind}|${section}|${path}|${digest}|${message}`;
  const now = Date.now();
  const last = recent.get(key) ?? 0;
  if (now - last < 2500) return;
  recent.set(key, now);

  void fetch("/api/site-issues", {
    method: "POST",
    credentials: "same-origin",
    headers: { "Content-Type": "application/json" },
    keepalive: true,
    body: JSON.stringify({
      kind: input.kind,
      path,
      message: message || null,
      digest: digest || null,
      section: section || null,
    }),
  }).catch(() => {});
}

/** Records one site-issue report when an error screen is shown. */
export function ReportSiteIssue({
  kind,
  path,
  message,
  digest,
  section,
}: {
  kind: SiteIssueKind;
  path?: string;
  message?: string;
  digest?: string;
  section?: string;
}) {
  const pathname = usePathname();
  useEffect(() => {
    reportSiteIssue({ kind, path: path || pathname || undefined, message, digest, section });
  }, [kind, path, pathname, message, digest, section]);
  return null;
}
