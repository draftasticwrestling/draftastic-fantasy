"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { notifyNavigationStart } from "@/app/components/NavigationProgress";
import { reportSiteIssue } from "@/app/components/siteIssueReport";

type Props = { token?: string; initialCode?: string };

export function JoinLeagueForm({ token, initialCode = "" }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [publicLoading, setPublicLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [code, setCode] = useState(initialCode);

  const redirectAfterJoin = (data: { redirect_to?: string; league_slug?: string }) => {
    setJoined(true);
    notifyNavigationStart();
    router.push(
      typeof data.redirect_to === "string"
        ? data.redirect_to
        : data.league_slug
          ? `/leagues/${data.league_slug}`
          : "/leagues"
    );
    router.refresh();
  };

  const handleJoinPublic = async () => {
    setPublicLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/leagues/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ public_quick_join: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        const message = data.error ?? "Could not join a public league.";
        setError(message);
        reportSiteIssue({ kind: "action_failed", section: "Join", message });
        return;
      }
      redirectAfterJoin(data);
    } catch {
      setError("Request failed.");
      reportSiteIssue({ kind: "action_failed", section: "Join", message: "Request failed." });
    } finally {
      setPublicLoading(false);
    }
  };

  const handleJoinWithToken = async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/leagues/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) {
        const message = data.error ?? "Could not join league.";
        setError(message);
        reportSiteIssue({ kind: "action_failed", section: "Join", message });
        return;
      }
      redirectAfterJoin(data);
    } catch {
      setError("Request failed.");
      reportSiteIssue({ kind: "action_failed", section: "Join", message: "Request failed." });
    } finally {
      setLoading(false);
    }
  };

  const handleJoinWithCode = async () => {
    const trimmed = code.trim();
    if (!trimmed) {
      setError("Enter a league code.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/leagues/join", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        const message = data.error ?? "Could not join league.";
        setError(message);
        reportSiteIssue({ kind: "action_failed", section: "Join", message });
        return;
      }
      redirectAfterJoin(data);
    } catch {
      setError("Request failed.");
      reportSiteIssue({ kind: "action_failed", section: "Join", message: "Request failed." });
    } finally {
      setLoading(false);
    }
  };

  if (joined) {
    return (
      <p style={{ color: "#166534" }}>Joining… redirecting to the league.</p>
    );
  }

  if (token) {
    return (
      <div>
        <button
          type="button"
          onClick={handleJoinWithToken}
          disabled={loading}
          style={{
            padding: "12px 20px",
            background: "#1a73e8",
            color: "#fff",
            border: "none",
            borderRadius: 8,
            fontSize: 16,
            fontWeight: 600,
            cursor: loading ? "not-allowed" : "pointer",
          }}
        >
          {loading ? "Joining…" : "Join league"}
        </button>
        {error && (
          <p style={{ marginTop: 12, color: "#b91c1c", fontSize: 14 }}>{error}</p>
        )}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ fontWeight: 600 }}>Join a Public League</div>
        <p style={{ margin: 0, color: "#555", fontSize: 14, lineHeight: 1.5 }}>
          No code needed. You&apos;ll join the current open public league (or start a new one as GM if none is open).
          Build your $100 roster. Scoring begins at the next Monday RAW (5:00 PM PT) once at least three factions have
          joined; if not, enrollment stays open another week.
        </p>
        <button
          type="button"
          onClick={handleJoinPublic}
          disabled={publicLoading}
          style={{
            padding: "12px 20px",
            background: "#1a73e8",
            color: "#fff",
            border: "none",
            borderRadius: 8,
            fontSize: 16,
            fontWeight: 600,
            cursor: publicLoading ? "not-allowed" : "pointer",
            alignSelf: "flex-start",
          }}
        >
          {publicLoading ? "Joining…" : "Join Public League"}
        </button>
      </div>

      <div style={{ borderTop: "1px solid #e5e7eb", paddingTop: 8 }} />

      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ fontWeight: 600 }}>Join a Private League</div>
        <p style={{ margin: 0, color: "#555", fontSize: 14 }}>
          Ask your GM for the code (format like ABCD-2FGH). Codes do not expire.
        </p>
        <input
          id="league-code"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          placeholder="XXXX-XXXX"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          style={{
            padding: "12px 14px",
            fontSize: 18,
            letterSpacing: "0.05em",
            fontWeight: 600,
            border: "1px solid #ccc",
            borderRadius: 8,
            maxWidth: 280,
          }}
        />
        <button
          type="button"
          onClick={handleJoinWithCode}
          disabled={loading}
          style={{
            padding: "12px 20px",
            background: "#fff",
            color: "#1a73e8",
            border: "2px solid #1a73e8",
            borderRadius: 8,
            fontSize: 16,
            fontWeight: 600,
            cursor: loading ? "not-allowed" : "pointer",
            alignSelf: "flex-start",
          }}
        >
          {loading ? "Joining…" : "Join with code"}
        </button>
      </div>

      {error && (
        <p style={{ margin: 0, color: "#b91c1c", fontSize: 14 }}>{error}</p>
      )}
    </div>
  );
}
