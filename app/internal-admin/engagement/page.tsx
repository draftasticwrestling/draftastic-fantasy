import type { CSSProperties } from "react";
import Link from "next/link";
import { getServiceRoleClient } from "@/lib/internalAdmin/serviceClient";
import {
  ENGAGEMENT_ADMIN_CACHE_SECONDS,
  getEngagementAdminSnapshot,
  getEngagementAdminUserTableRows,
  getEngagementAllTimeBundle,
} from "@/lib/internalAdmin/engagementAdminSnapshot";
import { getSeasonBySlug } from "@/lib/leagueSeasons";
import {
  ENGAGEMENT_ALL_TIME,
  ENGAGEMENT_ALL_TIME_PERIOD_KEYS,
  ENGAGEMENT_PERIOD_LABELS,
  ENGAGEMENT_SEASON_PERIOD_KEYS,
  engagementPeriodBounds,
  parseEngagementPeriodKey,
  type EngagementPeriodKey,
} from "@/lib/internalAdmin/engagementPeriods";
import type { EngagementRow } from "@/lib/internalAdmin/engagementStats";
import {
  activeDayBuckets,
  describeLastActive,
  isActiveInWindow,
  medianActiveDays,
  summarizeSeasonMemberActivity,
  type ActivityAudience,
  type SeasonMemberActivity,
} from "@/lib/internalAdmin/engagementUserActivity";
import { getVisitorComparison } from "@/lib/internalAdmin/engagementAudience";
import { VisitorComparison } from "./VisitorComparison";

export const metadata = {
  title: "Engagement — Site admin",
};

type ListedUser = SeasonMemberActivity & {
  name: string;
  email: string | null;
  teamsLabel: string | null;
};

const SINGLE_DAY_PERIODS = new Set<EngagementPeriodKey>(["today", "yesterday"]);

type SeasonMenuItem = { slug: string; label: string };

function seasonYearLabel(years: number[]): string {
  return [...years]
    .sort((a, b) => a - b)
    .map((year) => `'${String(year).slice(-2)}`)
    .join(", ");
}

function seasonMenuYear(slug: string, start: string, end: string): number | null {
  const startYear = Number(start.slice(0, 4));
  const endYear = Number(end.slice(0, 4));
  const namedForEndingEvent = getSeasonBySlug(slug)?.crossesCalendarYear === true;
  const year =
    namedForEndingEvent && Number.isInteger(endYear) && endYear >= 2000
      ? endYear
      : Number.isInteger(startYear) && startYear >= 2000
        ? startYear
        : endYear;
  return Number.isInteger(year) && year >= 2000 ? year : null;
}

function buildSeasonMenu(
  rows: { season_slug?: string | null; start_date?: string | null; end_date?: string | null }[]
): SeasonMenuItem[] {
  const bySlug = new Map<string, { years: Set<number>; latestStart: string }>();
  for (const row of rows) {
    const slug = (row.season_slug ?? "").trim();
    if (!slug) continue;
    const start = (row.start_date ?? "").trim();
    const end = (row.end_date ?? "").trim();
    const year = seasonMenuYear(slug, start, end);
    const entry = bySlug.get(slug) ?? { years: new Set<number>(), latestStart: "" };
    if (year != null) entry.years.add(year);
    if (start > entry.latestStart) entry.latestStart = start;
    bySlug.set(slug, entry);
  }
  return [...bySlug.entries()]
    .map(([slug, entry]) => {
      const name = getSeasonBySlug(slug)?.name ?? slug;
      const yearList = [...entry.years];
      const labelYears =
        getSeasonBySlug(slug)?.crossesCalendarYear === true && yearList.length > 0
          ? [Math.max(...yearList)]
          : yearList;
      const years = seasonYearLabel(labelYears);
      return {
        slug,
        label: years ? `${name} ${years}` : name,
        latestStart: entry.latestStart,
      };
    })
    .sort((a, b) => b.latestStart.localeCompare(a.latestStart) || a.label.localeCompare(b.label))
    .map(({ slug, label }) => ({ slug, label }));
}

function formatComputedAt(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function parseAudience(raw: string | undefined): ActivityAudience {
  if (raw === "inactive" || raw === "all") return raw;
  return "active";
}

function periodForScope(raw: string | undefined, allTime: boolean): EngagementPeriodKey {
  const parsed = parseEngagementPeriodKey(raw);
  if (allTime) {
    if (parsed === "full_season" || parsed === "season_to_date") return "all_time";
    return parsed;
  }
  if (parsed === "all_time") return "full_season";
  return parsed;
}

function defaultSortFor(who: ActivityAudience): { sort: string; dir: "asc" | "desc" } {
  if (who === "inactive") return { sort: "lastActive", dir: "asc" };
  if (who === "all") return { sort: "lastActive", dir: "desc" };
  return { sort: "activeDays", dir: "desc" };
}

async function getEmailByUserIds(
  admin: NonNullable<ReturnType<typeof getServiceRoleClient>>,
  userIds: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const remaining = new Set(userIds);
  if (remaining.size === 0) return out;

  for (let page = 1; page <= 25; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 100 });
    if (error) break;
    const users = data?.users ?? [];
    if (users.length === 0) break;
    for (const u of users) {
      if (!remaining.has(u.id)) continue;
      const email = (u.email ?? "").trim();
      if (email) out.set(u.id, email);
      remaining.delete(u.id);
    }
    if (remaining.size === 0) break;
  }
  return out;
}

async function listAllLeagueMembers(
  admin: NonNullable<ReturnType<typeof getServiceRoleClient>>
): Promise<Array<{ user_id: string; team_name?: string | null }>> {
  const rows: Array<{ user_id: string; team_name?: string | null }> = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await admin
      .from("league_members")
      .select("user_id, team_name")
      .range(from, from + 999);
    if (error || !data?.length) break;
    rows.push(...(data as Array<{ user_id: string; team_name?: string | null }>));
    if (data.length < 1000) break;
  }
  return rows;
}

async function getProfileNames(
  admin: NonNullable<ReturnType<typeof getServiceRoleClient>>,
  userIds: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (let i = 0; i < userIds.length; i += 100) {
    const chunk = userIds.slice(i, i + 100);
    const { data } = await admin.from("profiles").select("id, display_name").in("id", chunk);
    for (const row of (data ?? []) as { id?: string; display_name?: string | null }[]) {
      const name = (row.display_name ?? "").trim();
      if (row.id && name) out.set(row.id, name);
    }
  }
  return out;
}

export default async function InternalAdminEngagementPage({
  searchParams,
}: {
  searchParams: Promise<{ season?: string; period?: string; who?: string; sort?: string; dir?: string; q?: string }>;
}) {
  const {
    season: seasonParam = "",
    period: periodParam = "",
    who: whoParam = "",
    sort: sortParam = "",
    dir: dirParam = "",
    q: searchParam = "",
  } = await searchParams;
  const admin = getServiceRoleClient();
  if (!admin) {
    return (
      <div>
        <h1 style={{ marginTop: 0 }}>Engagement</h1>
        <p style={{ color: "var(--color-text-muted)" }}>
          Set <code>SUPABASE_SERVICE_ROLE_KEY</code> to read engagement analytics.
        </p>
      </div>
    );
  }

  const { data: seasonRows } = await admin
    .from("leagues")
    .select("season_slug, start_date, end_date")
    .not("season_slug", "is", null)
    .limit(4000);
  const seasons = buildSeasonMenu(
    (seasonRows ?? []) as { season_slug?: string | null; start_date?: string | null; end_date?: string | null }[]
  );
  const requestedSeason = seasons.find((item) => item.slug === seasonParam) ?? null;
  const allTime = !requestedSeason;
  const season = requestedSeason?.slug ?? ENGAGEMENT_ALL_TIME;
  const period = periodForScope(periodParam, allTime);
  const who = parseAudience(whoParam);
  const search = searchParam.trim();
  const sortDefault = defaultSortFor(who);
  const sortKey = sortParam || sortDefault.sort;
  const sortDir: "asc" | "desc" = dirParam === "asc" || dirParam === "desc" ? dirParam : sortDefault.dir;

  const allTimeBundle = allTime ? await getEngagementAllTimeBundle() : null;
  const snapshot = allTime
    ? (allTimeBundle?.snapshot ?? null)
    : season
      ? await getEngagementAdminSnapshot(season)
      : null;
  const userTable = !allTime && season ? await getEngagementAdminUserTableRows(season) : null;
  const periodSnapshot = snapshot?.periods[period] ?? null;
  const periodBounds = snapshot ? engagementPeriodBounds(period, allTime ? null : snapshot.seasonCalendar) : {};
  const visitorComparison = snapshot ? await getVisitorComparison(admin, periodBounds) : null;
  const lookbackDays = allTime ? null : (userTable?.lookbackDays ?? 120);
  const now = snapshot ? new Date(snapshot.computedAt) : new Date();

  const { data: leaguesInSeason } = !allTime && season
    ? await admin.from("leagues").select("id").eq("season_slug", season).limit(4000)
    : { data: [] };
  const seasonLeagueIds = ((leaguesInSeason ?? []) as { id?: string }[])
    .map((r) => r.id ?? "")
    .filter(Boolean);
  const membersRows = allTime
    ? await listAllLeagueMembers(admin)
    : seasonLeagueIds.length > 0
      ? (
          await admin
            .from("league_members")
            .select("user_id, team_name, league_id")
            .in("league_id", seasonLeagueIds)
        ).data
      : [];
  const seasonMembers = (membersRows ?? []) as Array<{
    user_id: string;
    team_name?: string | null;
  }>;
  const seasonUserIds = Array.from(new Set(seasonMembers.map((m) => m.user_id).filter(Boolean)));
  const teamsByUser = new Map<string, string[]>();
  for (const member of seasonMembers) {
    const team = (member.team_name ?? "").trim();
    if (!member.user_id || !team) continue;
    const list = teamsByUser.get(member.user_id) ?? [];
    if (!list.includes(team)) list.push(team);
    teamsByUser.set(member.user_id, list);
  }

  const allTimeActivity = new Map(
    (allTimeBundle?.activityByPeriod[period] ?? []).map((row) => [row.userId, row])
  );
  const activity = allTime
    ? seasonUserIds.map(
        (userId) =>
          allTimeActivity.get(userId) ?? {
            userId,
            activeDays: 0,
            lastActiveAt: null,
            signIns: 0,
            rosterMoves: 0,
          }
      )
    : summarizeSeasonMemberActivity(
        seasonUserIds,
        [...(userTable?.seasonRows ?? []), ...(userTable?.contentRows ?? [])] as EngagementRow[],
        periodBounds
      );
  const [emailByUser, profileByUser] = await Promise.all([
    getEmailByUserIds(admin, seasonUserIds),
    getProfileNames(admin, seasonUserIds),
  ]);

  const listed: ListedUser[] = activity.map((row) => {
    const email = emailByUser.get(row.userId) ?? null;
    const teams = teamsByUser.get(row.userId) ?? [];
    const profileName = profileByUser.get(row.userId) ?? "";
    const name = profileName || teams[0] || email || "User";
    const extraTeams = teams.filter((team) => team.toLowerCase() !== name.toLowerCase());
    return {
      ...row,
      name,
      email,
      teamsLabel: extraTeams.length > 0 ? extraTeams.join(", ") : null,
    };
  });

  const activeCount = listed.filter(isActiveInWindow).length;
  const inactiveCount = listed.length - activeCount;
  const medianDays = medianActiveDays(listed);
  const buckets = activeDayBuckets(listed);
  const singleDay = SINGLE_DAY_PERIODS.has(period);
  const rosterMoves = listed.reduce((sum, row) => sum + row.rosterMoves, 0);

  const needle = search.toLowerCase();
  const visible = listed.filter((row) => {
    if (who === "active" && !isActiveInWindow(row)) return false;
    if (who === "inactive" && isActiveInWindow(row)) return false;
    if (!needle) return true;
    const haystack = [row.name, row.email ?? "", row.teamsLabel ?? "", row.userId].join(" ").toLowerCase();
    return haystack.includes(needle);
  });

  const sortValue = (row: ListedUser): string | number => {
    switch (sortKey) {
      case "name":
        return row.name.toLowerCase();
      case "status":
        return isActiveInWindow(row) ? 1 : 0;
      case "signIns":
        return row.signIns;
      case "rosterMoves":
        return row.rosterMoves;
      case "lastActive":
        return row.lastActiveAt ? Date.parse(row.lastActiveAt) || 0 : 0;
      default:
        return row.activeDays;
    }
  };
  visible.sort((a, b) => {
    const av = sortValue(a);
    const bv = sortValue(b);
    const cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av).localeCompare(String(bv));
    if (cmp !== 0) return sortDir === "asc" ? cmp : -cmp;
    return a.name.localeCompare(b.name);
  });

  function queryHref(overrides: {
    period?: string;
    who?: ActivityAudience;
    sort?: string;
    dir?: "asc" | "desc";
    q?: string;
  }) {
    const params = new URLSearchParams();
    if (season && season !== ENGAGEMENT_ALL_TIME) params.set("season", season);
    const nextPeriod = overrides.period ?? period;
    const defaultPeriod = allTime ? "all_time" : "season_to_date";
    if (nextPeriod !== defaultPeriod) params.set("period", nextPeriod);
    const nextWho = overrides.who ?? who;
    if (nextWho !== "active") params.set("who", nextWho);
    const nextSort = overrides.sort ?? sortKey;
    const nextDir = overrides.dir ?? sortDir;
    const defaults = defaultSortFor(nextWho);
    if (nextSort !== defaults.sort) params.set("sort", nextSort);
    if (nextDir !== defaults.dir) params.set("dir", nextDir);
    const nextQ = overrides.q !== undefined ? overrides.q : search;
    if (nextQ.trim()) params.set("q", nextQ.trim());
    const qs = params.toString();
    return qs ? `/internal-admin/engagement?${qs}` : "/internal-admin/engagement";
  }

  function whoHref(next: ActivityAudience) {
    const defaults = defaultSortFor(next);
    return queryHref({ who: next, sort: defaults.sort, dir: defaults.dir });
  }

  function sortHref(nextSort: string) {
    const nextDir = sortKey === nextSort && sortDir === "desc" ? "asc" : "desc";
    return queryHref({ sort: nextSort, dir: nextDir });
  }

  function sortMark(key: string) {
    if (sortKey !== key) return "";
    return sortDir === "asc" ? " ↑" : " ↓";
  }

  const sinceMs = Date.parse(userTable?.sinceIso ?? "");
  const windowStartsBeforeHistory =
    !allTime &&
    !Number.isNaN(sinceMs) &&
    (!periodBounds.startInclusiveIso || Date.parse(periodBounds.startInclusiveIso) < sinceMs);
  const periodKeys = allTime ? ENGAGEMENT_ALL_TIME_PERIOD_KEYS : ENGAGEMENT_SEASON_PERIOD_KEYS;

  const listNoun =
    who === "inactive" ? "inactive user" : who === "all" ? (allTime ? "member" : "season member") : "active user";
  const listHeading = `${visible.length} ${visible.length === 1 ? listNoun : `${listNoun}s`}`;

  const kpi = periodSnapshot
    ? [
        ["Sign-ins", `${periodSnapshot.kpis.signIns} (${periodSnapshot.signInUniqueUsers} users)`],
        ["FA adds", String(periodSnapshot.kpis.faAdds)],
        ["Drops", String(periodSnapshot.kpis.drops)],
        ["Trades proposed", String(periodSnapshot.kpis.tradesProposed)],
        ["Trades executed", String(periodSnapshot.kpis.tradesExecuted)],
        ["My Faction views", String(periodSnapshot.kpis.myFactionViews)],
        ["Free Agents views", String(periodSnapshot.kpis.freeAgentsViews)],
        ["League Leaders views", String(periodSnapshot.kpis.leadersViews)],
        ["Article views", `${periodSnapshot.kpis.articleViews} (${periodSnapshot.articleViewUniqueUsers} users)`],
        ["Results views", `${periodSnapshot.kpis.resultsViews} (${periodSnapshot.resultsViewUniqueUsers} users)`],
        ["Logged-in page views", String(periodSnapshot.kpis.loggedInViews)],
        ["Logged-in sessions", String(periodSnapshot.kpis.sessionStarts)],
      ]
    : [];

  const cardStyle = (selected: boolean): CSSProperties => ({
    display: "block",
    textDecoration: "none",
    color: "inherit",
    border: `1px solid ${selected ? "var(--color-blue)" : "var(--color-border)"}`,
    borderRadius: 10,
    padding: "14px 16px",
    background: selected ? "var(--color-blue-bg)" : "var(--color-bg-card)",
    boxShadow: selected ? "inset 0 0 0 1px var(--color-blue)" : "none",
  });

  return (
    <div>
      <p style={{ marginBottom: 12 }}>
        <Link href="/internal-admin" className="app-link">
          ← Site admin
        </Link>
      </p>
      <h1 style={{ marginTop: 0, marginBottom: 8 }}>Engagement</h1>
      <p style={{ color: "var(--color-text-muted)", marginTop: 0, marginBottom: 16, maxWidth: 720 }}>
        {allTime
          ? "Everyone who has joined a league, across every season. A member is active when they sign in, open the site, or make a roster move in the selected window."
          : "Who showed up in this season, how many days they showed up, and who did not. A member is active when they sign in, open the site, or make a roster move in the selected window."}
      </p>

      <form method="get" style={{ marginBottom: 14, display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <input type="hidden" name="period" value={period} />
        {who !== "active" ? <input type="hidden" name="who" value={who} /> : null}
        <label htmlFor="season" style={{ fontWeight: 600 }}>
          View
        </label>
        <select id="season" name="season" defaultValue={season} className="app-input" style={{ maxWidth: 420 }}>
          <option value={ENGAGEMENT_ALL_TIME}>All time</option>
          {seasons.map((item) => (
            <option key={item.slug} value={item.slug}>
              {item.label}
            </option>
          ))}
        </select>
        <button type="submit" className="app-button">
          View
        </button>
      </form>

      <nav aria-label="Time period" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
        {periodKeys.map((key) => {
          const active = key === period;
          return (
            <Link
              key={key}
              href={queryHref({ period: key })}
              style={{
                padding: "6px 12px",
                borderRadius: 999,
                fontSize: 13,
                fontWeight: active ? 700 : 500,
                textDecoration: "none",
                border: `1px solid ${active ? "var(--color-blue)" : "var(--color-border)"}`,
                background: active ? "var(--color-bg-elevated)" : "var(--color-bg-card)",
                color: active ? "var(--color-blue)" : "var(--color-text)",
              }}
            >
              {ENGAGEMENT_PERIOD_LABELS[key]}
            </Link>
          );
        })}
      </nav>

      {!allTime && !season ? (
        <p style={{ color: "var(--color-text-muted)" }}>No seasons found.</p>
      ) : !snapshot ? (
        <p style={{ color: "var(--color-text-muted)" }}>
          Could not load engagement for {allTime ? "all time" : "this season"}.
        </p>
      ) : (
        <>
          <p style={{ fontSize: 13, color: "var(--color-text-muted)", marginTop: 0, marginBottom: 14 }}>
            {ENGAGEMENT_PERIOD_LABELS[period]}
            {allTime && period !== "all_time" ? " · all members" : ""}
            {!allTime && snapshot.seasonCalendar.startYmd
              ? ` · season ${snapshot.seasonCalendar.startYmd} → ${snapshot.seasonCalendar.endYmd ?? "open"}`
              : ""}
            {" · "}refreshed {formatComputedAt(snapshot.computedAt)}
          </p>
          {!allTime && snapshot.seasonCalendar.startYmd && snapshot.seasonCalendar.startYmd > now.toISOString().slice(0, 10) ? (
            <p style={{ color: "var(--color-text-muted)", fontSize: 13, marginTop: 0 }}>
              This season starts {snapshot.seasonCalendar.startYmd}. Activity recorded before that date still counts.
            </p>
          ) : null}

          {visitorComparison ? <VisitorComparison report={visitorComparison} /> : null}

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))",
              gap: 10,
              marginBottom: 12,
            }}
          >
            <Link href={whoHref("active")} style={cardStyle(who === "active")} aria-current={who === "active" ? "page" : undefined}>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13 }}>Active users</div>
              <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.2, marginTop: 4 }}>{activeCount}</div>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13, marginTop: 4 }}>
                Signed in, visited, or changed a roster
              </div>
            </Link>
            <Link href={whoHref("inactive")} style={cardStyle(who === "inactive")} aria-current={who === "inactive" ? "page" : undefined}>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13 }}>Inactive users</div>
              <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.2, marginTop: 4 }}>{inactiveCount}</div>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13, marginTop: 4 }}>
                No visit or action in this window
              </div>
            </Link>
            <div style={cardStyle(false)}>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13 }}>
                {singleDay ? "Roster moves" : "How often"}
              </div>
              <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.2, marginTop: 4 }}>
                {singleDay ? rosterMoves : medianDays == null ? "—" : `${medianDays} ${medianDays === 1 ? "day" : "days"}`}
              </div>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13, marginTop: 4 }}>
                {singleDay
                  ? "Adds, drops, and trades in this window"
                  : "Median days an active user showed up"}
              </div>
            </div>
          </div>

          {singleDay ? (
            <p style={{ color: "var(--color-text-muted)", fontSize: 14, marginTop: 0 }}>
              This window is a single day, so each active user has 1 active day. Use This week or Last 28 days to compare
              how often people show up.
            </p>
          ) : (
            <p style={{ color: "var(--color-text-muted)", fontSize: 14, marginTop: 0 }}>
              {activeCount === 0
                ? "No season members showed up in this window."
                : `${buckets.once} showed up 1 day · ${buckets.few} showed up 2–3 days · ${buckets.often} showed up 4 or more days`}
            </p>
          )}

          {allTime && allTimeBundle?.truncated ? (
            <p style={{ color: "var(--color-text-muted)", fontSize: 13, marginTop: 0 }}>
              This list hit the event cap, so the oldest activity is missing.
            </p>
          ) : null}
          {windowStartsBeforeHistory ? (
            <p style={{ color: "var(--color-text-muted)", fontSize: 13, marginTop: 0 }}>
              This list uses the last {lookbackDays} days of recorded activity. Earlier visits are not included.
            </p>
          ) : null}

          <form method="get" action="/internal-admin/engagement" style={{ display: "flex", flexWrap: "wrap", gap: 10, margin: "8px 0 14px" }}>
            {season !== ENGAGEMENT_ALL_TIME ? <input type="hidden" name="season" value={season} /> : null}
            <input type="hidden" name="period" value={period} />
            {who !== "active" ? <input type="hidden" name="who" value={who} /> : null}
            {sortKey !== sortDefault.sort ? <input type="hidden" name="sort" value={sortKey} /> : null}
            {sortDir !== sortDefault.dir ? <input type="hidden" name="dir" value={sortDir} /> : null}
            <label style={{ flex: "1 1 220px", minWidth: 180 }}>
              <input
                type="search"
                name="q"
                defaultValue={search}
                placeholder="Name, team, or email"
                aria-label="Search season members"
                className="app-input"
                style={{ width: "100%" }}
              />
            </label>
            <button type="submit" className="app-button">
              Search
            </button>
            {search ? (
              <Link href={queryHref({ q: "" })} className="app-link" style={{ alignSelf: "center", fontSize: 14 }}>
                Clear
              </Link>
            ) : null}
          </form>

          <section
            style={{
              border: "1px solid var(--color-border)",
              borderRadius: 10,
              padding: "12px 14px",
              background: "var(--color-bg-card)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap", alignItems: "baseline" }}>
              <h2 style={{ margin: 0, fontSize: "1.05rem" }}>
                {listHeading}
                {search ? " matching search" : ""}
              </h2>
              {who !== "all" ? (
                <Link className="app-link" href={whoHref("all")} style={{ fontSize: 14 }}>
                  Show all {listed.length} members
                </Link>
              ) : null}
            </div>
            <p style={{ color: "var(--color-text-muted)", fontSize: 13, margin: "8px 0 12px" }}>
              {period === "all_time"
                ? "Active days, sign-ins, and roster moves cover every recorded visit and action."
                : allTime
                  ? `Last active is their latest recorded visit or action, including days outside this window. Active days and the other counts only include ${ENGAGEMENT_PERIOD_LABELS[period].toLowerCase()}.`
                  : `Last active is their latest visit or action in the last ${lookbackDays} days, including days outside this window. Active days and the other counts only include ${ENGAGEMENT_PERIOD_LABELS[period].toLowerCase()}.`}
            </p>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--color-border)", textAlign: "left" }}>
                    <th style={{ padding: "8px 6px" }}>
                      <Link className="app-link" href={sortHref("name")}>
                        User{sortMark("name")}
                      </Link>
                    </th>
                    <th style={{ padding: "8px 6px" }}>
                      <Link className="app-link" href={sortHref("status")}>
                        Status{sortMark("status")}
                      </Link>
                    </th>
                    <th style={{ padding: "8px 6px" }}>
                      <Link className="app-link" href={sortHref("activeDays")} title="Distinct UTC days with a visit or action in this window">
                        Active days{sortMark("activeDays")}
                      </Link>
                    </th>
                    <th style={{ padding: "8px 6px" }}>
                      <Link className="app-link" href={sortHref("lastActive")}>
                        Last active{sortMark("lastActive")}
                      </Link>
                    </th>
                    <th style={{ padding: "8px 6px" }}>
                      <Link className="app-link" href={sortHref("signIns")}>
                        Sign-ins{sortMark("signIns")}
                      </Link>
                    </th>
                    <th style={{ padding: "8px 6px" }}>
                      <Link className="app-link" href={sortHref("rosterMoves")} title="Free-agent adds, drops, and trades in this window">
                        Roster moves{sortMark("rosterMoves")}
                      </Link>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => {
                    const active = isActiveInWindow(row);
                    const last = describeLastActive(row.lastActiveAt, now, lookbackDays);
                    return (
                      <tr key={row.userId} style={{ borderBottom: "1px solid var(--color-border)" }}>
                        <td style={{ padding: "8px 6px" }}>
                          <Link href={`/internal-admin/users/${row.userId}`} className="app-link" style={{ fontWeight: 600 }}>
                            {row.name}
                          </Link>
                          <div style={{ color: "var(--color-text-muted)", fontSize: 12 }}>
                            {[row.email, row.teamsLabel].filter(Boolean).join(" · ") || "No email found"}
                          </div>
                        </td>
                        <td style={{ padding: "8px 6px" }}>
                          <span
                            style={{
                              display: "inline-block",
                              padding: "2px 8px",
                              borderRadius: 999,
                              fontSize: 12,
                              fontWeight: 700,
                              color: active ? "#166534" : "var(--color-text-muted)",
                              background: active ? "#ecfdf3" : "var(--color-bg-elevated)",
                            }}
                          >
                            {active ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td style={{ padding: "8px 6px", fontWeight: 600 }}>
                          {row.activeDays === 0 ? "—" : row.activeDays === 1 ? "1 day" : `${row.activeDays} days`}
                        </td>
                        <td style={{ padding: "8px 6px" }}>
                          <div>{last.relative}</div>
                          {last.absolute ? (
                            <div style={{ color: "var(--color-text-muted)", fontSize: 12 }}>{last.absolute}</div>
                          ) : null}
                        </td>
                        <td style={{ padding: "8px 6px" }}>{row.signIns}</td>
                        <td style={{ padding: "8px 6px" }}>{row.rosterMoves}</td>
                      </tr>
                    );
                  })}
                  {visible.length === 0 ? (
                    <tr>
                      <td colSpan={6} style={{ padding: "12px 6px", color: "var(--color-text-muted)" }}>
                        {listed.length === 0
                          ? "No season members found."
                          : search
                            ? "No members match that search."
                            : who === "inactive"
                              ? "Every season member showed up in this window."
                              : "No season members showed up in this window."}
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </section>

          <details style={{ marginTop: 18 }}>
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>Event totals</summary>
            <p style={{ color: "var(--color-text-muted)", fontSize: 13, maxWidth: 720 }}>
              These count actions, not people. Article and results views are site-wide. Totals refresh about every{" "}
              {Math.round(ENGAGEMENT_ADMIN_CACHE_SECONDS / 3600)} hour
              {ENGAGEMENT_ADMIN_CACHE_SECONDS === 3600 ? "" : "s"}.
            </p>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
                gap: 10,
                marginBottom: 18,
              }}
            >
              {kpi.map(([label, value]) => (
                <div
                  key={label}
                  style={{
                    border: "1px solid var(--color-border)",
                    borderRadius: 10,
                    padding: "12px 14px",
                    background: "var(--color-bg-card)",
                  }}
                >
                  <div style={{ color: "var(--color-text-muted)", fontSize: 13 }}>{label}</div>
                  <div style={{ fontWeight: 700, marginTop: 4 }}>{value}</div>
                </div>
              ))}
            </div>
            <h3 style={{ fontSize: "1rem" }}>Daily trend (UTC days, latest 21)</h3>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--color-border)", textAlign: "left" }}>
                    <th style={{ padding: "8px 6px" }}>Date (UTC)</th>
                    <th style={{ padding: "8px 6px" }}>Sign-ins</th>
                    <th style={{ padding: "8px 6px" }}>FA adds</th>
                    <th style={{ padding: "8px 6px" }}>Drops</th>
                    <th style={{ padding: "8px 6px" }}>Trades executed</th>
                    <th style={{ padding: "8px 6px" }}>Logged-in page views</th>
                    <th style={{ padding: "8px 6px" }}>Article views</th>
                    <th style={{ padding: "8px 6px" }}>Results views</th>
                  </tr>
                </thead>
                <tbody>
                  {(snapshot.dailyTrend ?? []).map((r) => (
                    <tr key={r.day} style={{ borderBottom: "1px solid var(--color-border)" }}>
                      <td style={{ padding: "8px 6px", fontFamily: "monospace" }}>{r.day}</td>
                      <td style={{ padding: "8px 6px" }}>{r.signIns}</td>
                      <td style={{ padding: "8px 6px" }}>{r.faAdds}</td>
                      <td style={{ padding: "8px 6px" }}>{r.drops}</td>
                      <td style={{ padding: "8px 6px" }}>{r.tradesExecuted}</td>
                      <td style={{ padding: "8px 6px" }}>{r.loggedInViews}</td>
                      <td style={{ padding: "8px 6px" }}>{r.articleViews}</td>
                      <td style={{ padding: "8px 6px" }}>{r.resultsViews}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
    </div>
  );
}
