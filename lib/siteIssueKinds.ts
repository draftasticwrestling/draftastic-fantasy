export const SITE_ISSUE_KINDS = [
  "something_went_wrong",
  "page_failed",
  "action_failed",
  "section_failed",
  "draft_stalled",
] as const;

export type SiteIssueKind = (typeof SITE_ISSUE_KINDS)[number];

export function isSiteIssueKind(value: string | null | undefined): value is SiteIssueKind {
  return (
    value === "something_went_wrong" ||
    value === "page_failed" ||
    value === "action_failed" ||
    value === "section_failed" ||
    value === "draft_stalled"
  );
}

export function siteIssueKindLabel(kind: string): string {
  if (kind === "page_failed") return "Page failed to load";
  if (kind === "action_failed") return "Action failed";
  if (kind === "section_failed") return "Section failed";
  if (kind === "draft_stalled") return "Draft stalled";
  return "Something went wrong";
}

/** Validation and expected rules. These are not site failures. */
export function isRoutineUserMessage(message: string): boolean {
  const text = message.trim();
  if (!text) return true;
  return /invalid login|invalid credentials|email not confirmed|confirm your email|already registered|user already|enter (a|your)|select (a|your|who)|pick a manager|you must accept|passwords do not match|password must be at least|league is full|no open public|not authenticated|sign in to|not a member|you are not a member|not your turn|already been drafted|already drafted|already on your roster|not on your roster|roster full|cap room|weekly add|pending trade|league code|display name|catchphrase|at least \d+|female wrestler|add your ranked|token or code|ineligible|choose who to drop|need \$|offline leagues|temporarily limiting messages|rate limit|for security, wait|for security purposes|only request this after|roster drops this week|remains for drops|locked while .+ is in progress/i.test(
    text
  );
}
