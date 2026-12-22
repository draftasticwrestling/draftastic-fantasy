"use client";

import { ReportSiteIssue } from "./components/siteIssueReport";
import { RecoverSiteError } from "./components/RecoverSiteError";

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="app-page" style={{ maxWidth: 640, margin: "0 auto" }}>
      <ReportSiteIssue kind="something_went_wrong" message={error.message} digest={error.digest} />
      <RecoverSiteError message={error.message} />
      <h1 style={{ fontSize: "1.25rem", marginBottom: 16 }}>Something went wrong</h1>
      <p style={{ color: "var(--color-text-muted)", marginBottom: 16 }}>
        This page failed to load. Try again, or go back and open it once more.
      </p>
      <button type="button" className="app-button" onClick={() => reset()}>
        Try again
      </button>
    </main>
  );
}
