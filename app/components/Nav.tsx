"use client";

import { useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { User } from "@supabase/supabase-js";
import type { Profile } from "@/lib/profiles";
import { siteLogoHref } from "@/lib/siteLogo";
import { computeFantasyHomeHref, getLeagueSlugFromPath } from "@/lib/fantasyHomeHref";
import { LAST_LEAGUE_STORAGE_KEY, rememberLastLeague, writeLastLeagueCookie } from "@/lib/lastLeagueCookie";
import { pleDefaultHref, pleHrefForEntry, pleNavEntriesForLeagueWindow, type PleNavEntry } from "@/lib/pleLeagueMenu";
import { leagueShowsMatchupsInNav } from "@/lib/leagueNavVisibility";
import { leagueUsesSalaryCap, ROAD_TO_SUMMERSLAM_SEASON_SLUG } from "@/lib/leagueStructure";
import { resolveManagerPresetDisplayUrl } from "@/lib/managerAvatarPresets";
import { getXpLevelInfo } from "@/lib/xp/xpLevels";
import { PLAY_PATH } from "@/lib/playFunnel";
import { notifyNavigationStart } from "@/app/components/NavigationProgress";
import { HistoryBackButton } from "@/app/components/HistoryBackButton";
import { mergeAnonymousHowItWorksViewIfNeeded } from "@/lib/client/howItWorksEngagement";
import { isPastEndOfDayPst } from "@/lib/pstCivilTime";

const LAST_LEAGUE_KEY = LAST_LEAGUE_STORAGE_KEY;

/** Show NEW above Leaderboards through end of day PT (~one month from launch). */
const LEADERBOARDS_NAV_NEW_UNTIL_YMD = "2026-09-02";

/** Exact match for Home; prefix match for every other destination. */
function rememberLastLeagueForMyLeagues() {
  try {
    const last = localStorage.getItem(LAST_LEAGUE_KEY);
    if (last) writeLastLeagueCookie(last);
  } catch {
    /* ignore */
  }
}

function pathIsActive(pathname: string, href: string): boolean {
  return href === "/"
    ? pathname === "/"
    : pathname === href || pathname.startsWith(`${href}/`);
}

function mobileNavLinkClass(pathname: string, href: string): string {
  return `nav-mobile-panel-link${pathIsActive(pathname, href) ? " is-active" : ""}`;
}

function headerNavLinkClass(pathname: string, href: string): string {
  return `nav-top-link${pathIsActive(pathname, href) ? " is-active" : ""}`;
}

function LeaderboardsNavLabel({ stacked, showNew }: { stacked?: boolean; showNew: boolean }) {
  if (!showNew) return <>Leaderboards</>;
  return (
    <span className={`nav-link-with-new${stacked ? " nav-link-with-new--stacked" : ""}`}>
      <span className="nav-link-new-badge" aria-hidden="true">
        New
      </span>
      <span>Leaderboards</span>
    </span>
  );
}

type LeagueItem = {
  slug: string;
  name: string;
  role: "commissioner" | "owner";
  league_type?: string | null;
  season_slug?: string | null;
  start_date?: string | null;
  end_date?: string | null;
};

type MobileLeagueSectionKey = "league" | "my-team" | "wrestlers" | "matchups" | "ple" | "draft" | "gm-tools";

/** Admin destinations shown in the header menu. Mock Draft stays in the public Play links. */
const ADMIN_MENU_SECTIONS: readonly {
  title: string;
  links: readonly { href: string; label: string; primary?: boolean }[];
}[] = [
  {
    title: "Admin portal",
    links: [{ href: "/internal-admin", label: "Site admin", primary: true }],
  },
] as const;

function getActivePrimary(pathname: string, slug: string): MobileLeagueSectionKey | null {
  if (!slug) return null;
  const base = `/leagues/${slug}`;
  if (pathname === base || pathname === `${base}/`) return "league";
  if (!pathname.startsWith(`${base}/`)) return null;
  const rest = pathname.slice(base.length + 1).split("/")[0];
  if (rest === "standings" || rest === "roster-changes") return "league";
  if (rest === "faction") return "my-team";
  if (rest === "team" || rest === "transactions" || rest === "team-log" || rest === "watchlist" || rest === "edit-team-info" || rest === "faction-actions") return "my-team";
  if (rest === "") return "league";
  if (rest === "wrestlers" || rest === "league-leaders" || rest === "stat-corrections") return "wrestlers";
  if (rest === "matchups" || rest === "playoffs") return "matchups";
  if (rest === "ple") return "ple";
  if (rest === "draft" || rest === "draft-history" || rest === "draft-settings") return "draft";
  if (rest === "notify-league" || rest === "manage-rosters" || rest === "league-settings" || rest === "pending-trades") return "gm-tools";
  return null;
}

type FantasyMobileTabKey = "league" | "faction" | "matchups" | "wrestlers" | "draft";

function getFantasyMobilePrimaryTab(
  pathname: string,
  slug: string,
  opts?: { showMatchupsInTopNav?: boolean }
): FantasyMobileTabKey | null {
  if (!slug) return null;
  const base = `/leagues/${slug}`;
  if (pathname === base || pathname === `${base}/`) return "league";
  if (!pathname.startsWith(`${base}/`)) return null;

  const after = pathname.slice(base.length + 1);
  const head = after.split("/")[0] ?? "";

  if (head === "faction") return "faction";
  if (head === "team") return "faction";
  if (head === "transactions" || head === "team-log" || head === "watchlist" || head === "edit-team-info" || head === "faction-actions") return "faction";

  if (head === "matchups" || head === "playoffs") return "matchups";

  if (head === "wrestlers" || head === "league-leaders" || head === "stat-corrections") return "wrestlers";

  if (head === "draft" || head === "draft-history" || head === "draft-settings") {
    return opts?.showMatchupsInTopNav ? "league" : "draft";
  }

  return "league";
}

export default function Nav() {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [leagues, setLeagues] = useState<LeagueItem[]>([]);
  const [adminOpen, setAdminOpen] = useState(false);
  const [leagueSwitcherOpen, setLeagueSwitcherOpen] = useState(false);
  const [hoverPrimary, setHoverPrimary] = useState<"my-team" | "league" | "wrestlers" | "matchups" | "ple" | "draft" | "gm-tools" | null>(null);
  const [lastVisitedSlug, setLastVisitedSlug] = useState<string | null>(null);
  const [accountHoverTitle, setAccountHoverTitle] = useState<string>("");
  const adminRef = useRef<HTMLDivElement>(null);
  const leagueSwitcherRef = useRef<HTMLDivElement>(null);
  const leagueSwitcherButtonRef = useRef<HTMLButtonElement>(null);
  const mobileMenuRef = useRef<HTMLDivElement>(null);
  const mobileTabBarRef = useRef<HTMLDivElement>(null);
  const secondaryWrapRef = useRef<HTMLElement>(null);
  const closeTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [tabBarReady, setTabBarReady] = useState(false);
  const [leaguePanelRect, setLeaguePanelRect] = useState<{ top: number; left: number; width: number } | null>(null);
  const [scheduledPle, setScheduledPle] = useState<{ href: string; label: string } | null>(null);

  const setHoverPrimaryStable = (value: typeof hoverPrimary) => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
    setHoverPrimary(value);
  };

  const handlePrimaryEnter = (primary: typeof hoverPrimary, e: React.MouseEvent) => {
    const from = e.relatedTarget;
    if (from instanceof Node && secondaryWrapRef.current?.contains(from)) return;
    setHoverPrimaryStable(primary);
  };

  const handleLowerBarLeave = (e: React.MouseEvent) => {
    const to = e.relatedTarget;
    if (to instanceof Node && secondaryWrapRef.current?.contains(to)) return;
    if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    closeTimeoutRef.current = setTimeout(() => setHoverPrimary(null), 150);
  };

  const handleLowerBarEnter = () => {
    if (closeTimeoutRef.current) {
      clearTimeout(closeTimeoutRef.current);
      closeTimeoutRef.current = null;
    }
  };

  useEffect(() => {
    setTabBarReady(true);
  }, []);

  useEffect(() => {
    const supabase = createClient();
    supabase.auth.getUser().then(({ data: { user: u } }) => setUser(u ?? null));
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });
    return () => subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (!user?.id) {
      setProfile(null);
      setLeagues([]);
      setAccountHoverTitle("");
      return;
    }
    void mergeAnonymousHowItWorksViewIfNeeded();
    const supabase = createClient();
    const loadProfile = () => {
      supabase
        .from("profiles")
        .select("id, display_name, avatar_url, is_site_admin, created_at, updated_at")
        .eq("id", user.id)
        .maybeSingle()
        .then(({ data }) => setProfile(data as Profile | null));
    };
    loadProfile();
    (async () => {
      try {
        const { data } = await supabase
          .from("user_xp_state")
          .select("total_xp")
          .eq("user_id", user.id)
          .maybeSingle();
        const xp = Math.max(0, Number((data as { total_xp?: number } | null)?.total_xp ?? 0));
        const level = getXpLevelInfo(xp);
        const lines = [
          user.email?.trim() || "",
          `${xp.toLocaleString()} XP`,
          level.label,
        ].filter(Boolean);
        setAccountHoverTitle(lines.join("\n"));
      } catch {
        setAccountHoverTitle(user.email?.trim() || "");
      }
    })();
    const onProfileUpdated = () => loadProfile();
    window.addEventListener("draftastic-profile-updated", onProfileUpdated);
    fetch("/api/me/leagues")
      .then((r) => r.json())
      .then((data: { leagues?: LeagueItem[] }) => {
        const list = data?.leagues ?? [];
        setLeagues(list);
        try {
          const last = localStorage.getItem(LAST_LEAGUE_KEY);
          if (last && list.some((l: LeagueItem) => l.slug === last)) setLastVisitedSlug(last);
          else if (list.length > 0 && !last) setLastVisitedSlug(list[0].slug);
        } catch {
          /* ignore */
        }
      })
      .catch(() => setLeagues([]));
    return () => window.removeEventListener("draftastic-profile-updated", onProfileUpdated);
  }, [user?.id]);

  const slugFromPath = getLeagueSlugFromPath(pathname);

  /** Site admins previewing a league from internal admin are not members — merge nav metadata for that slug. */
  useEffect(() => {
    if (!user?.id || !profile?.is_site_admin || !slugFromPath) return;
    let cancelled = false;
    fetch(`/api/me/leagues?previewSlug=${encodeURIComponent(slugFromPath)}`)
      .then((r) => r.json())
      .then((data: { leagues?: LeagueItem[] }) => {
        if (cancelled) return;
        const list = data?.leagues ?? [];
        setLeagues((prev) => {
          const bySlug = new Map(prev.map((x) => [x.slug, x]));
          for (const l of list) {
            bySlug.set(l.slug, l);
          }
          return Array.from(bySlug.values());
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user?.id, profile?.is_site_admin, slugFromPath]);
  useEffect(() => {
    if (slugFromPath) {
      setLastVisitedSlug(slugFromPath);
      try {
        rememberLastLeague(slugFromPath);
      } catch {
        /* ignore */
      }
    }
  }, [slugFromPath]);

  const currentLeagueSlug =
    slugFromPath ?? (lastVisitedSlug && leagues.some((l) => l.slug === lastVisitedSlug) ? lastVisitedSlug : null) ?? leagues[0]?.slug ?? null;

  const currentLeague = leagues.find((l) => l.slug === currentLeagueSlug);
  const isRtsLeague = (currentLeague?.season_slug ?? null) === ROAD_TO_SUMMERSLAM_SEASON_SLUG;
  const isCommissioner = currentLeague?.role === "commissioner";
  const isSalaryCapLeague = leagueUsesSalaryCap(currentLeague?.league_type);
  const showMatchupsInTopNav = leagueShowsMatchupsInNav(currentLeague?.league_type);
  const isSiteAdmin = Boolean(profile?.is_site_admin);
  const activePrimary = currentLeagueSlug ? getActivePrimary(pathname, currentLeagueSlug) : null;

  useEffect(() => {
    return () => {
      if (closeTimeoutRef.current) clearTimeout(closeTimeoutRef.current);
    };
  }, []);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      const target = e.target;
      if (!(target instanceof Node)) return;
      if (adminRef.current && !adminRef.current.contains(target)) setAdminOpen(false);
      const leagueWrap = leagueSwitcherRef.current;
      const leaguePanel = document.getElementById("nav-league-switcher-panel");
      const clickedInsideLeague = leagueWrap?.contains(target) || leaguePanel?.contains(target);
      if (!clickedInsideLeague) setLeagueSwitcherOpen(false);
      const mobilePanel = document.getElementById("nav-mobile-panel");
      const inMobilePanel = mobilePanel?.contains(target);
      const inHeader = mobileMenuRef.current?.contains(target);
      const inTabBar = mobileTabBarRef.current?.contains(target);
      if (!inHeader && !inMobilePanel && !inTabBar) setMobileMenuOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  useEffect(() => {
    if (!leagueSwitcherOpen) {
      setLeaguePanelRect(null);
      return;
    }
    const btn = leagueSwitcherButtonRef.current;
    if (!btn) return;
    const updateRect = () => {
      const r = btn.getBoundingClientRect();
      setLeaguePanelRect({ top: r.bottom + 4, left: r.left, width: Math.max(r.width, 160) });
    };
    updateRect();
    window.addEventListener("scroll", updateRect, true);
    window.addEventListener("resize", updateRect);
    return () => {
      window.removeEventListener("scroll", updateRect, true);
      window.removeEventListener("resize", updateRect);
    };
  }, [leagueSwitcherOpen]);

  const handleSignOut = async () => {
    const supabase = createClient();
    await supabase.auth.signOut();
    router.refresh();
  };

  const rosterHref = currentLeagueSlug ? `/leagues/${currentLeagueSlug}/faction` : "#";
  const desktopMyFactionHref =
    currentLeagueSlug && user?.id
      ? `/leagues/${currentLeagueSlug}/team/${encodeURIComponent(user.id)}`
      : currentLeagueSlug
        ? `/leagues/${currentLeagueSlug}/team`
        : "#";
  const fantasyHref = computeFantasyHomeHref({ user, pathname, leagues, lastVisitedSlug });

  const pleNavItems: PleNavEntry[] = currentLeagueSlug
    ? pleNavEntriesForLeagueWindow(
        currentLeague?.season_slug ?? null,
        currentLeague?.start_date ?? null,
        currentLeague?.end_date ?? null
      )
    : [];
  const pleBarHref = !currentLeagueSlug
    ? "#"
    : isRtsLeague
      ? pleDefaultHref(
          currentLeagueSlug,
          currentLeague?.season_slug ?? null,
          currentLeague?.start_date ?? null,
          currentLeague?.end_date ?? null
        )
      : scheduledPle?.href ?? "/event-results?tab=upcoming&show=ple";

  useEffect(() => {
    if (!currentLeagueSlug || isRtsLeague) {
      setScheduledPle(null);
      return;
    }
    let cancelled = false;
    setScheduledPle(null);
    fetch(`/api/leagues/${encodeURIComponent(currentLeagueSlug)}/next-ple`)
      .then(async (res) => (res.ok ? res.json() : null))
      .then((data: { href?: string; label?: string } | null) => {
        if (cancelled || !data?.href) return;
        setScheduledPle({ href: data.href, label: data.label?.trim() || "Next PLE" });
      })
      .catch(() => {
        if (!cancelled) setScheduledPle(null);
      });
    return () => {
      cancelled = true;
    };
  }, [currentLeagueSlug, isRtsLeague]);

  function pleEntryIsActive(entry: PleNavEntry): boolean {
    if (!currentLeagueSlug) return false;
    const href = pleHrefForEntry(currentLeagueSlug, entry);
    return pathname === href || pathname === `${href}/`;
  }

  const myTeamSub = currentLeagueSlug
    ? [
        ...(user?.id
          ? [
              {
                href: `/leagues/${currentLeagueSlug}/team/${encodeURIComponent(user.id)}`,
                label: "My Faction",
              },
            ]
          : [{ href: `/leagues/${currentLeagueSlug}/team`, label: "My Faction" }]),
        { href: `/leagues/${currentLeagueSlug}/transactions`, label: "Faction Log" },
        { href: `/leagues/${currentLeagueSlug}/watchlist`, label: "Watchlist" },
        { href: `/leagues/${currentLeagueSlug}/edit-team-info`, label: "Edit Faction Info" },
      ]
    : [];
  const leagueSub = currentLeagueSlug
    ? [
        { href: `/leagues/${currentLeagueSlug}`, label: "League" },
        { href: `/leagues/${currentLeagueSlug}/standings`, label: "Standings" },
        { href: `/leagues/${currentLeagueSlug}/roster-changes`, label: "Transactions" },
        { href: `/leagues/${currentLeagueSlug}/wrestlers/free-agents`, label: "Free Agents" },
      ]
    : [];
  const draftSub =
    currentLeagueSlug && !isSalaryCapLeague
      ? [
          { href: `/leagues/${currentLeagueSlug}/draft`, label: "Draft" },
          { href: `/leagues/${currentLeagueSlug}/draft-history`, label: "Draft History" },
          {
            href: `/leagues/${currentLeagueSlug}/league-settings#draft-settings-heading`,
            label: "Draft Settings",
          },
        ]
      : [];
  const gmSub = currentLeagueSlug
    ? [
        { href: `/leagues/${currentLeagueSlug}/league-settings`, label: "League Settings" },
        ...(isSalaryCapLeague
          ? []
          : [
              { href: `/leagues/${currentLeagueSlug}/pending-trades`, label: "Pending Transactions" },
              { href: `/leagues/${currentLeagueSlug}/manage-rosters`, label: "Manage Rosters" },
            ]),
        { href: `/leagues/${currentLeagueSlug}/notify-league`, label: "Notify League" },
      ]
    : [];
  const wrestlersSub = currentLeagueSlug
    ? [
        { href: `/leagues/${currentLeagueSlug}/wrestlers/league-leaders`, label: "League Leaders" },
        { href: `/leagues/${currentLeagueSlug}/wrestlers/free-agents`, label: "Free Agents" },
        { href: `/leagues/${currentLeagueSlug}/stat-corrections`, label: "Stat Corrections" },
      ]
    : [];

  /**
   * Full league strip (switcher, sections, join/create) should only appear
   * inside fantasy/league routes, not on top-level marketing/site pages.
   */
  const isFantasyRoute = pathname.startsWith("/leagues") || pathname.startsWith("/league");
  const showLeagueLowerBar = Boolean(user && leagues.length > 0 && currentLeagueSlug && isFantasyRoute);
  /** Signed in but not in any league yet: show join + create inside fantasy flows only. */
  const showNoLeagueLowerBar = Boolean(user && leagues.length === 0 && isFantasyRoute);

  const closeMobileMenu = () => setMobileMenuOpen(false);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileMenuOpen]);

  const fantasyMobileTab = currentLeagueSlug
    ? getFantasyMobilePrimaryTab(pathname, currentLeagueSlug, { showMatchupsInTopNav })
    : null;

  const showLeaderboardsNew = !isPastEndOfDayPst(LEADERBOARDS_NAV_NEW_UNTIL_YMD);

  if (pathname === "/coming-soon") return null;

  return (
    <>
      <header className="nav-header" ref={mobileMenuRef}>
        <div className="nav-header-bar">
          <HistoryBackButton />
          <Link href="/" className="nav-header-brand-wrap">
            <img src={siteLogoHref()} alt="" className="nav-header-logo" />
            <span className="nav-header-brand nav-header-brand-full">Draftastic Pro Wrestling</span>
            <span className="nav-header-brand nav-header-brand-short" aria-hidden>Draftastic</span>
          </Link>

          <nav className="nav-top-links nav-top-links-desk" aria-label="Site">
            <Link href="/news" className={headerNavLinkClass(pathname, "/news")}>News</Link>
            <Link href="/event-results" className={headerNavLinkClass(pathname, "/event-results")}>Results</Link>
            <Link href="/wrestlers" className={headerNavLinkClass(pathname, "/wrestlers")}>Wrestlers</Link>
            <Link href="/statistics" className={headerNavLinkClass(pathname, "/statistics")}>Statistics</Link>
            <Link
              href="/leaderboards"
              className={headerNavLinkClass(pathname, "/leaderboards")}
              aria-label={showLeaderboardsNew ? "Leaderboards, new" : undefined}
            >
              <LeaderboardsNavLabel stacked showNew={showLeaderboardsNew} />
            </Link>
            <Link href="/faq" className={headerNavLinkClass(pathname, "/faq")}>FAQ</Link>
            <Link href="/about-us" className={headerNavLinkClass(pathname, "/about-us")}>About Us</Link>
          </nav>

          <div className="nav-header-account nav-header-account-desk">
            {user ? (
              <>
                <Link
                  href="/account"
                  className="nav-header-link nav-header-account-link"
                  title={accountHoverTitle || user.email || undefined}
                  style={{ display: "inline-flex", alignItems: "center", gap: 8 }}
                >
                  {profile?.avatar_url?.trim() ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={resolveManagerPresetDisplayUrl(profile.avatar_url.trim())}
                      alt=""
                      width={28}
                      height={28}
                      style={{
                        borderRadius: 999,
                        objectFit: "cover",
                        border: "1px solid rgba(0,0,0,0.12)",
                      }}
                    />
                  ) : null}
                  <span>{profile?.display_name?.trim() || user.email || "Signed in"}</span>
                </Link>
                <button type="button" onClick={handleSignOut} className="nav-header-btn">
                  Sign out
                </button>
              </>
            ) : (
              <>
                <Link href="/" className="nav-header-link">Home</Link>
                <Link href="/auth/sign-in" className="nav-header-link">Sign in</Link>
              </>
            )}
          </div>

        </div>

        <div className="nav-header-sub nav-header-actions-desk">
          <nav className="nav-header-play" aria-label="Play">
            {user && leagues.length === 0 && fantasyHref !== PLAY_PATH ? (
              <Link href={fantasyHref} className={headerNavLinkClass(pathname, fantasyHref)}>
                Fantasy
              </Link>
            ) : null}
            <Link href="/how-it-works" className={headerNavLinkClass(pathname, "/how-it-works")}>
              How It Works
            </Link>
            <Link href="/mock-draft" className={headerNavLinkClass(pathname, "/mock-draft")}>
              Mock Draft
            </Link>
            {user && leagues.length > 0 ? (
              <Link href="/my-leagues" className={headerNavLinkClass(pathname, "/my-leagues")} onClick={rememberLastLeagueForMyLeagues}>
                My Leagues
              </Link>
            ) : null}
          </nav>
          <div className="nav-header-sub-actions">
            <Link href={PLAY_PATH} className="nav-header-cta">
              Play Now
            </Link>
            {user && isSiteAdmin ? (
              <div className="nav-dropdown-wrap" ref={adminRef}>
                <button
                  type="button"
                  className="nav-dropdown-trigger nav-header-admin-trigger"
                  onClick={() => setAdminOpen((o) => !o)}
                  aria-expanded={adminOpen}
                  aria-haspopup="true"
                >
                  Admin Menu
                  <span aria-hidden>▾</span>
                </button>
                {adminOpen && (
                  <div className="nav-dropdown-panel" style={{ minWidth: 200 }}>
                    {ADMIN_MENU_SECTIONS.map((section) => (
                      <div key={section.title}>
                        <div className="nav-dropdown-section-title" role="presentation">
                          {section.title}
                        </div>
                        {section.links.map(({ href, label, primary }) => (
                          <Link
                            key={href}
                            href={href}
                            className={primary ? "nav-dropdown-link-primary" : undefined}
                            onClick={() => setAdminOpen(false)}
                          >
                            {label}
                          </Link>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : null}
          </div>
        </div>

        {mobileMenuOpen && typeof document !== "undefined" && createPortal(
          <>
          <button
            type="button"
            className="nav-mobile-backdrop"
            aria-label="Close menu"
            onClick={closeMobileMenu}
          />
          <div
            id="nav-mobile-panel"
            className="nav-mobile-panel"
            role="dialog"
            aria-modal="true"
            aria-label="Site menu"
          >
          <div className="nav-mobile-panel-head">
            <p className="nav-mobile-panel-title">Menu</p>
            <button type="button" className="nav-mobile-panel-close" onClick={closeMobileMenu} aria-label="Close menu">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <polyline points="15 6 9 12 15 18" />
              </svg>
            </button>
          </div>
          <nav className="nav-mobile-panel-inner" aria-label="Site">
            <p className="nav-mobile-section-title">Browse</p>
            <Link href="/" className={mobileNavLinkClass(pathname, "/")} onClick={closeMobileMenu}>
              Home
            </Link>
            <Link href="/news" className={mobileNavLinkClass(pathname, "/news")} onClick={closeMobileMenu}>
              News
            </Link>
            <Link href="/event-results" className={mobileNavLinkClass(pathname, "/event-results")} onClick={closeMobileMenu}>
              Results
            </Link>
            <Link href="/wrestlers" className={mobileNavLinkClass(pathname, "/wrestlers")} onClick={closeMobileMenu}>
              Wrestlers
            </Link>
            <Link href="/statistics" className={mobileNavLinkClass(pathname, "/statistics")} onClick={closeMobileMenu}>
              Statistics
            </Link>
            <Link
              href="/leaderboards"
              className={mobileNavLinkClass(pathname, "/leaderboards")}
              onClick={closeMobileMenu}
              aria-label={showLeaderboardsNew ? "Leaderboards, new" : undefined}
            >
              <LeaderboardsNavLabel stacked showNew={showLeaderboardsNew} />
            </Link>
            <Link href="/faq" className={mobileNavLinkClass(pathname, "/faq")} onClick={closeMobileMenu}>
              FAQ
            </Link>
            <Link href="/about-us" className={mobileNavLinkClass(pathname, "/about-us")} onClick={closeMobileMenu}>
              About Us
            </Link>
            <p className="nav-mobile-section-title">Play</p>
            {user && leagues.length === 0 && fantasyHref !== PLAY_PATH ? (
              <Link href={fantasyHref} className={mobileNavLinkClass(pathname, fantasyHref)} onClick={closeMobileMenu}>
                Fantasy
              </Link>
            ) : null}
            <Link href="/how-it-works" className={mobileNavLinkClass(pathname, "/how-it-works")} onClick={closeMobileMenu}>
              How It Works
            </Link>
            <Link href="/mock-draft" className={mobileNavLinkClass(pathname, "/mock-draft")} onClick={closeMobileMenu}>
              Mock Draft
            </Link>
            {user && leagues.length > 0 ? (
              <Link
                href="/my-leagues"
                className={mobileNavLinkClass(pathname, "/my-leagues")}
                onClick={() => {
                  closeMobileMenu();
                  rememberLastLeagueForMyLeagues();
                }}
              >
                My Leagues
              </Link>
            ) : null}
            <Link
              href={PLAY_PATH}
              className={`nav-mobile-panel-cta${pathname === PLAY_PATH ? " is-active" : ""}`}
              onClick={closeMobileMenu}
            >
              Play Now
            </Link>
            {isSiteAdmin
              ? ADMIN_MENU_SECTIONS.map((section) => (
                  <div key={section.title}>
                    <p className="nav-mobile-section-title">{section.title}</p>
                    {section.links.map(({ href, label }) => (
                      <Link key={href} href={href} className={mobileNavLinkClass(pathname, href)} onClick={closeMobileMenu}>
                        {label}
                      </Link>
                    ))}
                  </div>
                ))
              : null}
          </nav>
          <div className="nav-mobile-panel-account">
            {user ? (
              <>
                <Link
                  href="/account"
                  className={mobileNavLinkClass(pathname, "/account")}
                  onClick={closeMobileMenu}
                  title={accountHoverTitle || user.email || undefined}
                >
                  {profile?.display_name?.trim() || user.email || "Account"}
                </Link>
                <button type="button" onClick={() => { handleSignOut(); closeMobileMenu(); }} className="nav-mobile-panel-btn">
                  Sign out
                </button>
              </>
            ) : (
              <Link href="/auth/sign-in" className={mobileNavLinkClass(pathname, "/auth/sign-in")} onClick={closeMobileMenu}>
                Sign in
              </Link>
            )}
          </div>
          </div>
          </>,
          document.body
        )}
      </header>

      {showNoLeagueLowerBar && (
        <div
          className="nav-lower-bar"
          onMouseLeave={handleLowerBarLeave}
          onMouseEnter={handleLowerBarEnter}
        >
          <nav className="nav-primary-wrap" aria-label="Fantasy">
            <ul className="nav-primary-list">
              <li>
                <span className="nav-secondary-label" style={{ paddingLeft: 0 }}>
                  You&apos;re not in a league yet
                </span>
              </li>
              <li className="nav-primary-item-create-league">
                <div className="nav-primary-create-join-group" role="group" aria-label="League actions">
                  <Link href={PLAY_PATH} className={`nav-primary-link-join ${pathname === PLAY_PATH ? "is-active" : ""}`}>
                    Play Now
                  </Link>
                </div>
              </li>
            </ul>
          </nav>
          <nav className="nav-secondary-wrap" aria-label="Get started">
            <ul className="nav-secondary-list">
              <li>
                <span className="nav-secondary-context">
                  Join a public league or create your own — start with Play Now.
                </span>
              </li>
            </ul>
          </nav>
        </div>
      )}

      {showLeagueLowerBar && (
        <div
          className="nav-lower-bar"
          onMouseLeave={handleLowerBarLeave}
          onMouseEnter={handleLowerBarEnter}
        >
          <nav className="nav-primary-wrap nav-league-desktop" aria-label="League">
            <ul className="nav-primary-list">
              <li>
                <div className="nav-dropdown-wrap" ref={leagueSwitcherRef}>
                  <button
                    ref={leagueSwitcherButtonRef}
                    type="button"
                    className="nav-dropdown-trigger nav-primary-link"
                    style={{ border: "none", background: "none", cursor: "pointer", font: "inherit", color: "inherit" }}
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setLeagueSwitcherOpen((o) => !o);
                    }}
                    aria-expanded={leagueSwitcherOpen}
                    aria-haspopup="true"
                    aria-label="Switch league"
                  >
                    {currentLeague?.name ?? currentLeagueSlug} ▾
                  </button>
                  {leagueSwitcherOpen &&
                    leaguePanelRect &&
                    typeof document !== "undefined" &&
                    createPortal(
                      <div
                        id="nav-league-switcher-panel"
                        className="nav-dropdown-panel nav-dropdown-panel-portal"
                        style={{
                          position: "fixed",
                          top: leaguePanelRect.top,
                          left: leaguePanelRect.left,
                          width: leaguePanelRect.width,
                          minWidth: 160,
                        }}
                      >
                        {leagues.map((l) => (
                          <Link
                            key={l.slug}
                            href={`/leagues/${l.slug}`}
                            onClick={() => {
                              setLeagueSwitcherOpen(false);
                              rememberLastLeague(l.slug);
                            }}
                          >
                            {l.name}
                            {l.role === "commissioner" ? " (GM)" : ""}
                          </Link>
                        ))}
                      </div>,
                      document.body
                    )}
                </div>
              </li>
              <li onMouseEnter={(e) => handlePrimaryEnter("league", e)}>
                <Link
                  href={currentLeagueSlug ? `/leagues/${currentLeagueSlug}` : "#"}
                  className={`nav-primary-link ${activePrimary === "league" ? "is-active" : ""}`}
                >
                  League
                </Link>
              </li>
              <li onMouseEnter={(e) => handlePrimaryEnter("my-team", e)}>
                <Link
                  href={desktopMyFactionHref}
                  className={`nav-primary-link ${activePrimary === "my-team" ? "is-active" : ""}`}
                >
                  My Faction
                </Link>
              </li>
              <li onMouseEnter={(e) => handlePrimaryEnter("wrestlers", e)}>
                <Link
                  href={wrestlersSub[0]?.href ?? (currentLeagueSlug ? `/leagues/${currentLeagueSlug}/wrestlers/league-leaders` : "#")}
                  prefetch={false}
                  className={`nav-primary-link ${activePrimary === "wrestlers" ? "is-active" : ""}`}
                >
                  Statistics
                </Link>
              </li>
              {currentLeague && leagueShowsMatchupsInNav(currentLeague.league_type) && (
                <li>
                  <Link
                    href={currentLeagueSlug ? `/leagues/${currentLeagueSlug}/matchups` : "#"}
                    className={`nav-primary-link ${activePrimary === "matchups" ? "is-active" : ""}`}
                  >
                    Matchups
                  </Link>
                </li>
              )}
              <li onMouseEnter={(e) => handlePrimaryEnter("ple", e)}>
                <Link
                  href={pleBarHref}
                  className={`nav-primary-link ${activePrimary === "ple" ? "is-active" : ""}`}
                >
                  PLEs
                </Link>
              </li>
              {!isSalaryCapLeague && (
                <li onMouseEnter={(e) => handlePrimaryEnter("draft", e)}>
                  <Link
                    href={draftSub[0]?.href ?? (currentLeagueSlug ? `/leagues/${currentLeagueSlug}/draft` : "#")}
                    className={`nav-primary-link ${activePrimary === "draft" ? "is-active" : ""}`}
                  >
                    Draft
                  </Link>
                </li>
              )}
              {isCommissioner && (
                <li onMouseEnter={(e) => handlePrimaryEnter("gm-tools", e)}>
                  <Link
                    href={gmSub[0]?.href ?? (currentLeagueSlug ? `/leagues/${currentLeagueSlug}/league-settings` : "#")}
                    className={`nav-primary-link ${activePrimary === "gm-tools" ? "is-active" : ""}`}
                  >
                    GM Tools
                  </Link>
                </li>
              )}
              <li className="nav-primary-item-create-league">
                <div className="nav-primary-create-join-group" role="group" aria-label="League actions">
                  <Link href={PLAY_PATH} className={`nav-primary-link-join ${pathname === PLAY_PATH ? "is-active" : ""}`}>
                    Play Now
                  </Link>
                </div>
              </li>
            </ul>
          </nav>

          <nav className="nav-secondary-wrap nav-league-desktop" aria-label="Section" ref={secondaryWrapRef}>
            <ul className="nav-secondary-list">
              {(hoverPrimary ?? activePrimary) === "my-team" &&
                myTeamSub.map(({ href, label }) => {
                  const isActive = pathname === href || pathname.startsWith(href + "/");
                  return (
                    <li key={href}>
                      <Link href={href} className={`nav-secondary-link ${isActive ? "is-active" : ""}`}>
                        {label}
                      </Link>
                    </li>
                  );
                })}
              {(hoverPrimary ?? activePrimary) === "league" &&
                leagueSub.map(({ href, label }) => {
                  const isActive = pathname === href || pathname.startsWith(href + "/");
                  const isLeagueHome = href === `/leagues/${currentLeagueSlug}`;
                  const active = isLeagueHome ? pathname === href || pathname === `${href}/` : isActive;
                  return (
                    <li key={href}>
                      <Link href={href} className={`nav-secondary-link ${active ? "is-active" : ""}`}>
                        {label}
                      </Link>
                    </li>
                  );
                })}
              {(hoverPrimary ?? activePrimary) === "draft" && !isSalaryCapLeague &&
                draftSub.map(({ href, label }) => {
                  const isActive = href === `/leagues/${currentLeagueSlug}/draft`
                    ? pathname === href || pathname === `${href}/`
                    : pathname === href || pathname.startsWith(href + "/");
                  return (
                    <li key={href}>
                      <Link href={href} className={`nav-secondary-link ${isActive ? "is-active" : ""}`}>
                        {label}
                      </Link>
                    </li>
                  );
                })}
              {(hoverPrimary ?? activePrimary) === "gm-tools" &&
                gmSub.map(({ href, label }) => {
                  const isActive = pathname === href || pathname.startsWith(href + "/");
                  return (
                    <li key={href}>
                      <Link href={href} className={`nav-secondary-link ${isActive ? "is-active" : ""}`}>
                        {label}
                      </Link>
                    </li>
                  );
                })}
              {(hoverPrimary ?? activePrimary) === "matchups" && leagueShowsMatchupsInNav(currentLeague?.league_type) && (
                <li>
                  <span className="nav-secondary-context">Matchups</span>
                </li>
              )}
              {(hoverPrimary ?? activePrimary) === "ple" &&
                currentLeagueSlug &&
                isRtsLeague &&
                pleNavItems.map((entry) => {
                  const href = pleHrefForEntry(currentLeagueSlug, entry);
                  const active = pleEntryIsActive(entry);
                  return (
                    <li key={entry.kind === "wrestlemania" ? "ple-wm" : `ple-${entry.pathKey}`}>
                      <Link href={href} className={`nav-secondary-link ${active ? "is-active" : ""}`}>
                        {entry.label}
                      </Link>
                    </li>
                  );
                })}
              {(hoverPrimary ?? activePrimary) === "ple" && currentLeagueSlug && !isRtsLeague && scheduledPle ? (
                <li>
                  <Link
                    href={scheduledPle.href}
                    className={`nav-secondary-link ${pathname === scheduledPle.href ? "is-active" : ""}`}
                  >
                    {scheduledPle.label}
                  </Link>
                </li>
              ) : null}
              {(hoverPrimary ?? activePrimary) === "wrestlers" &&
                wrestlersSub.map(({ href, label }) => {
                  const isActive = pathname === href || pathname.startsWith(href + "/");
                  return (
                    <li key={href}>
                      <Link href={href} prefetch={false} className={`nav-secondary-link ${isActive ? "is-active" : ""}`}>
                        {label}
                      </Link>
                    </li>
                  );
                })}
              {!(hoverPrimary ?? activePrimary) && showLeagueLowerBar && (
                <li>
                  <span className="nav-secondary-context">League</span>
                </li>
              )}
            </ul>
          </nav>

          <div className="nav-league-mobile" aria-label="League navigation">
            <div className="nav-league-mobile-row">
              <label className="nav-league-mobile-label" htmlFor="mobile-league-switcher">
                League
              </label>
              <select
                id="mobile-league-switcher"
                className="nav-league-mobile-select nav-league-mobile-select-on-dark"
                value={currentLeagueSlug ?? ""}
                onChange={(e) => {
                  const nextSlug = e.target.value;
                  if (!nextSlug || nextSlug === currentLeagueSlug) return;
                  rememberLastLeague(nextSlug);
                  notifyNavigationStart(e.currentTarget);
                  router.push(`/leagues/${nextSlug}`);
                }}
              >
                {leagues.map((l) => (
                  <option key={l.slug} value={l.slug}>
                    {l.name}{l.role === "commissioner" ? " (GM)" : ""}
                  </option>
                ))}
              </select>
            </div>

            {currentLeagueSlug && user?.id ? (
              <nav className="nav-fantasy-mobile-tabs" aria-label="Fantasy sections">
                <Link
                  href={`/leagues/${currentLeagueSlug}`}
                  className={`nav-fantasy-mobile-tab ${fantasyMobileTab === "league" ? "is-active" : ""}`}
                >
                  League
                </Link>
                <Link
                  href={`/leagues/${currentLeagueSlug}/faction`}
                  className={`nav-fantasy-mobile-tab ${fantasyMobileTab === "faction" ? "is-active" : ""}`}
                >
                  Faction
                </Link>
                {showMatchupsInTopNav ? (
                  <Link
                    href={`/leagues/${currentLeagueSlug}/matchups`}
                    className={`nav-fantasy-mobile-tab ${fantasyMobileTab === "matchups" ? "is-active" : ""}`}
                  >
                    Matchups
                  </Link>
                ) : null}
                <Link
                  href={`/leagues/${currentLeagueSlug}/wrestlers/league-leaders`}
                  prefetch={false}
                  className={`nav-fantasy-mobile-tab ${fantasyMobileTab === "wrestlers" ? "is-active" : ""}`}
                >
                  Wrestlers
                </Link>
                {!isSalaryCapLeague && !showMatchupsInTopNav ? (
                  <Link
                    href={`/leagues/${currentLeagueSlug}/draft`}
                    className={`nav-fantasy-mobile-tab ${fantasyMobileTab === "draft" ? "is-active" : ""}`}
                  >
                    Draft
                  </Link>
                ) : null}
              </nav>
            ) : null}

          </div>
        </div>
      )}

      {tabBarReady &&
        createPortal(
          <div className="nav-mobile-tabbar-wrap" ref={mobileTabBarRef}>
            <nav className="nav-mobile-tabbar" aria-label="Primary">
              <Link
                href="/"
                className={`nav-mobile-tabbar-item${pathname === "/" ? " is-active" : ""}`}
                aria-current={pathname === "/" ? "page" : undefined}
                onClick={closeMobileMenu}
              >
                <TabIcon name="home" />
                <span>Home</span>
              </Link>
              <Link
                href="/event-results"
                className={`nav-mobile-tabbar-item${pathIsActive(pathname, "/event-results") ? " is-active" : ""}`}
                aria-current={pathIsActive(pathname, "/event-results") ? "page" : undefined}
                onClick={closeMobileMenu}
              >
                <TabIcon name="results" />
                <span>Results</span>
              </Link>
              <Link
                href={fantasyHref}
                className={`nav-mobile-tabbar-item${playTabIsActive(pathname) ? " is-active" : ""}`}
                aria-current={playTabIsActive(pathname) ? "page" : undefined}
                onClick={closeMobileMenu}
              >
                <TabIcon name="play" />
                <span>Play</span>
              </Link>
              <Link
                href="/statistics"
                className={`nav-mobile-tabbar-item${pathIsActive(pathname, "/statistics") ? " is-active" : ""}`}
                aria-current={pathIsActive(pathname, "/statistics") ? "page" : undefined}
                onClick={closeMobileMenu}
              >
                <TabIcon name="stats" />
                <span>Stats</span>
              </Link>
              <button
                type="button"
                className={`nav-mobile-tabbar-item${mobileMenuOpen ? " is-active" : ""}`}
                onClick={() => setMobileMenuOpen((o) => !o)}
                aria-expanded={mobileMenuOpen}
                aria-controls="nav-mobile-panel"
                aria-label={mobileMenuOpen ? "Close more menu" : "More"}
              >
                <TabIcon name="more" />
                <span>More</span>
              </button>
            </nav>
          </div>,
          document.body
        )}
    </>
  );
}

function playTabIsActive(pathname: string): boolean {
  return (
    pathname === PLAY_PATH ||
    pathname.startsWith(`${PLAY_PATH}/`) ||
    pathname === "/fantasy" ||
    pathname.startsWith("/fantasy/") ||
    pathname === "/my-leagues" ||
    pathname.startsWith("/my-leagues/") ||
    pathname.startsWith("/leagues") ||
    pathname.startsWith("/league")
  );
}

function TabIcon({ name }: { name: "home" | "results" | "play" | "stats" | "more" }) {
  const common = {
    className: "nav-mobile-tabbar-icon",
    width: 22,
    height: 22,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.9,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };
  if (name === "home") {
    return (
      <svg {...common}>
        <path d="M4 10.5 12 4l8 6.5" />
        <path d="M6.5 9.8V20h11V9.8" />
      </svg>
    );
  }
  if (name === "results") {
    return (
      <svg {...common}>
        <rect x="4" y="5" width="16" height="15" rx="2" />
        <path d="M8 3.5v3M16 3.5v3M4 10h16" />
        <path d="M8 14h3M13 14h3M8 17h3" />
      </svg>
    );
  }
  if (name === "play") {
    return (
      <svg {...common}>
        <circle cx="12" cy="12" r="8.25" />
        <path d="M10.2 8.8v6.4L16 12z" fill="currentColor" stroke="none" />
      </svg>
    );
  }
  if (name === "stats") {
    return (
      <svg {...common}>
        <path d="M5 19V10" />
        <path d="M10 19V5" />
        <path d="M15 19v-7" />
        <path d="M20 19V8" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M5 7h14M5 12h14M5 17h14" />
    </svg>
  );
}
