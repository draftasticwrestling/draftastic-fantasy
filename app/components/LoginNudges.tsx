"use client";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { siteLogoHref } from "@/lib/siteLogo";

type Nudge = {
  key: string;
  title: string;
  body: string;
  paragraphs?: string[];
  kicker?: string;
  primaryCta: { label: string; href: string } | null;
  secondaryCta: { label: string; href: string } | null;
  /** From server: `once` = one time ever. `login` = again on the next sign-in. Default once per day. */
  persist?: "daily" | "once" | "login";
  loginStamp?: string;
};

/** YYYY-MM-DD in the user's local timezone — used to show each nudge at most once per day. */
function localCalendarDayKey(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function nudgeSeenStorageKey(nudgeKey: string): string {
  return `draftastic-login-nudge-seen:${nudgeKey}`;
}

function wasNudgeSeenToday(nudgeKey: string): boolean {
  try {
    const day = localStorage.getItem(nudgeSeenStorageKey(nudgeKey));
    return day === localCalendarDayKey();
  } catch {
    return false;
  }
}

function markNudgeSeenToday(nudgeKey: string): void {
  try {
    localStorage.setItem(nudgeSeenStorageKey(nudgeKey), localCalendarDayKey());
  } catch {
    // no-op (private mode, etc.)
  }
}

function nudgeDismissedForeverKey(nudgeKey: string): string {
  return `draftastic-login-nudge-dismissed-forever:${nudgeKey}`;
}

function wasNudgeDismissedForever(nudgeKey: string): boolean {
  try {
    return localStorage.getItem(nudgeDismissedForeverKey(nudgeKey)) === "1";
  } catch {
    return false;
  }
}

function markNudgeDismissedForever(nudgeKey: string): void {
  try {
    localStorage.setItem(nudgeDismissedForeverKey(nudgeKey), "1");
  } catch {
    // no-op
  }
}

function loginNudgeSeenKey(nudgeKey: string): string {
  return `draftastic-login-nudge-login:${nudgeKey}`;
}

function wasLoginNudgeSeen(nudgeKey: string, loginStamp: string): boolean {
  try {
    return localStorage.getItem(loginNudgeSeenKey(nudgeKey)) === loginStamp;
  } catch {
    return false;
  }
}

function markLoginNudgeSeen(nudgeKey: string, loginStamp: string): void {
  try {
    localStorage.setItem(loginNudgeSeenKey(nudgeKey), loginStamp);
  } catch {
    // no-op
  }
}

function shouldShowNudge(n: Nudge): boolean {
  if (n.persist === "once") return !wasNudgeDismissedForever(n.key);
  if (n.persist === "login") return !wasLoginNudgeSeen(n.key, n.loginStamp ?? "");
  return !wasNudgeSeenToday(n.key);
}

function isLeagueSetupPath(pathname: string | null): boolean {
  if (!pathname) return false;
  return /^\/leagues\/[^/]+\/(onboarding|salary-cap)(\/|$)/.test(pathname);
}

export default function LoginNudges() {
  const pathname = usePathname();
  const [loaded, setLoaded] = useState(false);
  const [nudges, setNudges] = useState<Nudge[]>([]);
  const [idx, setIdx] = useState(0);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/me/nudges")
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        const list = Array.isArray(data?.nudges) ? (data.nudges as Nudge[]) : [];
        const filtered = list.filter((n) => {
          if (!shouldShowNudge(n)) return false;
          if (n.key === "pending_league_setup" && isLeagueSetupPath(pathname)) return false;
          if (n.key === "salary_cap_budget_remaining" && isLeagueSetupPath(pathname)) return false;
          if (
            n.key === "beat_the_founders_invite" &&
            (pathname?.startsWith("/leagues/join") ||
              pathname?.startsWith("/leagues/beat-the-founders-league/onboarding"))
          ) {
            return false;
          }
          return true;
        });
        setNudges(filtered);
        setIdx(0);
        setLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setLoaded(true);
      });
    return () => {
      cancelled = true;
    };
  }, [pathname]);

  const current = useMemo(() => nudges[idx] ?? null, [nudges, idx]);

  const dismiss = () => {
    if (!current) return;
    if (current.persist === "once") markNudgeDismissedForever(current.key);
    else if (current.persist === "login") markLoginNudgeSeen(current.key, current.loginStamp ?? "");
    else markNudgeSeenToday(current.key);
    setIdx((v) => v + 1);
  };

  if (!loaded || !current || typeof document === "undefined") return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={current.title}
      className="login-nudge-overlay"
    >
      <div className="login-nudge-card">
        <div className="login-nudge-header">
          <img src={siteLogoHref()} alt="" className="login-nudge-logo" />
          <p className="login-nudge-kicker">{current.kicker?.trim() || "Draftastic reminder"}</p>
        </div>
        <h2 className="login-nudge-title">{current.title}</h2>
        {current.paragraphs && current.paragraphs.length > 0 ? (
          current.paragraphs.map((paragraph, paragraphIndex) => (
            <p key={`${current.key}-${paragraphIndex}`} className="login-nudge-body">
              {paragraph}
            </p>
          ))
        ) : (
          <p className="login-nudge-body">{current.body}</p>
        )}
        <div className="login-nudge-actions">
          <div className="login-nudge-cta-row">
            {current.primaryCta ? (
              <Link href={current.primaryCta.href} className="hub-hero-btn hub-hero-btn-primary" onClick={dismiss}>
                {current.primaryCta.label}
              </Link>
            ) : null}
            {current.secondaryCta ? (
              <Link href={current.secondaryCta.href} className="hub-hero-btn hub-hero-btn-outline" onClick={dismiss}>
                {current.secondaryCta.label}
              </Link>
            ) : null}
          </div>
          <button type="button" className="login-nudge-dismiss" onClick={dismiss}>
            Dismiss
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
