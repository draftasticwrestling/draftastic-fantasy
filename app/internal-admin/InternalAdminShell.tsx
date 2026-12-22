"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import styles from "./internal-admin.module.css";

type NavItem = {
  href: string;
  label: string;
  match: (p: string) => boolean;
};

const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: "User Management",
    items: [
      {
        href: "/internal-admin/users",
        label: "Users",
        match: (p) => p.startsWith("/internal-admin/users"),
      },
      {
        href: "/internal-admin/leagues",
        label: "Leagues",
        match: (p) => p.startsWith("/internal-admin/leagues"),
      },
      {
        href: "/internal-admin/engagement",
        label: "Engagement",
        match: (p) => p.startsWith("/internal-admin/engagement"),
      },
      {
        href: "/internal-admin/site-issues",
        label: "Site Issues",
        match: (p) => p.startsWith("/internal-admin/site-issues"),
      },
      {
        href: "/internal-admin/weekly-leaderboards",
        label: "Weekly XP",
        match: (p) => p.startsWith("/internal-admin/weekly-leaderboards"),
      },
    ],
  },
  {
    label: "Database Management",
    items: [
      {
        href: "/internal-admin/boxscore/events",
        label: "Events",
        match: (p) =>
          p.startsWith("/internal-admin/boxscore/events") ||
          p.startsWith("/internal-admin/events"),
      },
      {
        href: "/internal-admin/boxscore",
        label: "Wrestlers",
        match: (p) =>
          p === "/internal-admin/boxscore" ||
          p.startsWith("/internal-admin/boxscore/wrestlers") ||
          p.startsWith("/internal-admin/boxscore/tag-teams-stables"),
      },
      {
        href: "/internal-admin/boxscore/championships",
        label: "Championships",
        match: (p) => p.startsWith("/internal-admin/boxscore/championships"),
      },
      {
        href: "/internal-admin/salary-cap",
        label: "Salary Cap",
        match: (p) => p.startsWith("/internal-admin/salary-cap"),
      },
      {
        href: "/internal-admin/boxscore/options",
        label: "Options",
        match: (p) => p.startsWith("/internal-admin/boxscore/options"),
      },
      {
        href: "/internal-admin/stat-corrections",
        label: "Corrections",
        match: (p) => p.startsWith("/internal-admin/stat-corrections"),
      },
    ],
  },
  {
    label: "Website Management",
    items: [
      {
        href: "/internal-admin/breaking-news",
        label: "Breaking News",
        match: (p) => p.startsWith("/internal-admin/breaking-news"),
      },
      {
        href: "/internal-admin/articles",
        label: "Articles",
        match: (p) => p.startsWith("/internal-admin/articles"),
      },
    ],
  },
];

export function InternalAdminShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";

  return (
    <div className={styles.wrap}>
      <header className={styles.top}>
        <div className={styles.topRow}>
          <Link href="/internal-admin" className={styles.brand}>
            Draftastic
            <span className={styles.brandMuted}>Site admin</span>
          </Link>
          <Link href="/" className={styles.exitLink}>
            Exit to site
          </Link>
        </div>
        <nav className={styles.nav} aria-label="Site admin">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className={styles.navGroup}>
              <span className={styles.navGroupLabel}>{group.label}</span>
              {group.items.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  data-active={item.match(pathname) ? "true" : undefined}
                >
                  {item.label}
                </Link>
              ))}
            </div>
          ))}
        </nav>
      </header>
      <div className={styles.main}>{children}</div>
      <p className={styles.footerNote}>
        Privileged area — changes may affect live leagues and published content.{" "}
        <Link href="/news">View news</Link>
      </p>
    </div>
  );
}
