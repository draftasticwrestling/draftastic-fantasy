import Link from "next/link";
import styles from "./internal-admin.module.css";

const HOME_GROUPS = [
  {
    label: "User Management",
    items: [
      {
        href: "/internal-admin/users",
        title: "Users",
        desc: "Read-only directory of registered accounts (email, profile, site-admin flag). Requires service role env on the server.",
      },
      {
        href: "/internal-admin/leagues",
        title: "Leagues",
        desc: "Read-only search and league detail (members, active roster counts). Requires service role env on the server.",
      },
      {
        href: "/internal-admin/engagement",
        title: "Engagement",
        desc: "Which members are active, how many days they show up, and which have gone quiet — for one season or all time.",
      },
      {
        href: "/internal-admin/site-issues",
        title: "Site Issues",
        desc: "Broken pages, failed joins and saves, sections that fail while the page stays up, and drafts that stall.",
      },
      {
        href: "/internal-admin/weekly-leaderboards",
        title: "Weekly XP",
        desc: "Snapshot coverage, weekly-high and per-50 XP ledger tail, SQL verification pack, and league home Top 10 preview.",
      },
      {
        href: "/internal-admin/nudges",
        title: "Login nudges",
        desc: "Configure post-login popup reminders for user onboarding and in-season prompts.",
      },
    ],
  },
  {
    label: "Database Management",
    items: [
      {
        href: "/internal-admin/boxscore/events",
        title: "Events",
        desc: "Edit shows, matches, and promos (PWBS workflow). Use the Events tab in the admin bar or start here.",
      },
      {
        href: "/internal-admin/boxscore",
        title: "Wrestlers",
        desc: "Wrestlers, tag teams, stables, and related roster tools used by results and fantasy scoring.",
      },
      {
        href: "/internal-admin/boxscore/championships",
        title: "Championships",
        desc: "Current champions and championship history edits.",
      },
      {
        href: "/internal-admin/salary-cap",
        title: "Salary Cap",
        desc: "Current monthly wrestler values, plus the frozen book for any salary cap league, including leagues you are not in.",
      },
      {
        href: "/internal-admin/boxscore/options",
        title: "Options",
        desc: "Event type, stipulation, and special match winner labels (merged with built-in lists).",
      },
      {
        href: "/internal-admin/stat-corrections",
        title: "Corrections",
        desc: "Publish notices shown on league Stat corrections tabs; writes audit log.",
      },
      {
        href: "/internal-admin/events",
        title: "Events JSON inspector",
        desc: "Read-only search and raw matches JSON (debugging).",
      },
    ],
  },
  {
    label: "Website Management",
    items: [
      {
        href: "/internal-admin/breaking-news",
        title: "Breaking News",
        desc: "Homepage chyron below the hero banner — schedule announcements with optional links.",
      },
      {
        href: "/internal-admin/articles",
        title: "Articles",
        desc: "Draft, publish, and edit Markdown posts for /news.",
      },
    ],
  },
] as const;

export default function InternalAdminHomePage() {
  return (
    <div>
      <h1 className={styles.pageTitle}>Site admin</h1>
      <p className={styles.intro}>
        Manage news articles and internal tools. League commissioners use GM tools inside each league; this area is
        for site admins only.
      </p>
      {HOME_GROUPS.map((group) => (
        <section key={group.label} className={styles.homeGroup}>
          <h2 className={styles.homeGroupTitle}>{group.label}</h2>
          <ul className={styles.homeGroupList}>
            {group.items.map((item) => (
              <li key={item.href}>
                <Link href={item.href} className={styles.cardLink}>
                  <span className={styles.cardTitle}>{item.title}</span>
                  <span className={styles.cardDesc}>{item.desc}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
