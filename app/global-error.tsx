"use client";

import { useEffect } from "react";
import { reportSiteIssue } from "./components/siteIssueReport";
import { RecoverSiteError } from "./components/RecoverSiteError";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    reportSiteIssue({
      kind: "something_went_wrong",
      message: error.message,
      digest: error.digest,
    });
  }, [error.message, error.digest]);

  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", margin: 0, padding: 24 }}>
        <RecoverSiteError message={error.message} />
        <h1 style={{ fontSize: "1.25rem" }}>Something went wrong</h1>
        <p style={{ color: "#555" }}>This page failed to load.</p>
        <button type="button" onClick={() => reset()}>
          Try again
        </button>
      </body>
    </html>
  );
}
