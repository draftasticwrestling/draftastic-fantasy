import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { SimpleStatusSpan } from "@/app/components/ProposalStatusSpan";
import { LeagueStandingsTable } from "@/app/leagues/[slug]/LeagueStandingsTable";
import { siteAdminGetLeagueBySlug } from "@/lib/internalAdmin/siteAdminLeagues";
import { getServiceRoleClient } from "@/lib/internalAdmin/serviceClient";
import {
  computeMatchupWltByUserId,
  getLeagueWeeklyMatchups,
  getPointsByOwnerForLeagueWithBonuses,
  getScheduledMatchupsForWeek,
  getWeeksInRange,
  getXpSeededMemberUserIds,
} from "@/lib/leagueMatchups";
import { getEffectiveLeagueStartDate, type LeagueMember } from "@/lib/leagues";
import {
  isBeatTheFoundersLeagueSlug,
  salaryCapHeadToHeadBreaksTiesWithSeasonPoints,
} from "@/lib/beatTheFoundersLeague";
import { BeatTheFoundersInvites } from "@/app/internal-admin/leagues/[slug]/BeatTheFoundersInvites";
import {
  getRosterRulesForLeague,
  leagueIncludesNxt,
  leagueUsesHeadToHeadRecords,
  leagueUsesSalaryCap,
} from "@/lib/leagueStructure";
import { getXpDisplayByUserIds } from "@/lib/xp/getXpDisplayByUserIds";
import {
  adminAddRosterEntryAction,
  adminAddUserToLeagueAction,
  adminApproveDraftReviewAction,
  adminArchiveLeagueAction,
  adminBulkMoveMembersAction,
  adminClearDraftOrderAction,
  adminClearInactiveLeagueAction,
  adminDeleteLeagueAction,
  adminMarkOfflineDraftReadyForReviewAction,
  adminMoveUserToLeagueAction,
  adminRedrawDraftOrderAction,
  adminRemoveRosterEntryAction,
  adminRemoveUserFromLeagueAction,
  adminRestartDraftAction,
  adminRunAutopickDraftAction,
  adminUnarchiveLeagueAction,
} from "../actions";
import { getLeagueTransactionStats } from "@/lib/leagueTransactionStats";
import { LEAGUE_AUTO_ARCHIVE_DAYS_AFTER_END } from "@/lib/leagueArchiveConstants";
import {
  PRIVATE_LEAGUE_ABANDON_ARCHIVE_AFTER_DAYS,
  PRIVATE_LEAGUE_INACTIVE_AFTER_DAYS,
} from "@/lib/leagueAdminLifecycle";
import { addDaysToYmd } from "@/lib/publicLeagueSchedule";
import { MemberPovQuickNav } from "./MemberPovQuickNav";
import { RunAutopickSubmitButton } from "./RunAutopickSubmitButton";

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return { title: `${decodeURIComponent(slug)} — League — Site admin` };
}

function draftTypeLabel(value: string | null | undefined): string {
  const t = String(value ?? "").trim().toLowerCase();
  if (!t) return "Autopick (default)";
  if (t === "offline") return "Offline";
  if (t === "autopick") return "Autopick";
  if (t === "snake" || t === "linear") return "Autopick (legacy)";
  return t;
}

export default async function InternalAdminLeagueDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ review?: string; ok?: string; err?: string }>;
}) {
  const { slug: raw } = await params;
  const { review = "", ok = "", err = "" } = await searchParams;
  const slug = decodeURIComponent(raw);
  const admin = getServiceRoleClient();
  if (!admin) {
    return (
      <div>
        <p style={{ color: "var(--color-text-muted)" }}>
          <Link href="/internal-admin/leagues" className="app-link">
            ← Leagues
          </Link>
        </p>
        <p style={{ color: "var(--color-red)" }}>Service role key is not configured.</p>
      </div>
    );
  }

  const { detail, error } = await siteAdminGetLeagueBySlug(admin, slug);
  if (error) {
    return (
      <div>
        <p style={{ marginBottom: 16 }}>
          <Link href="/internal-admin/leagues" className="app-link">
            ← Leagues
          </Link>
        </p>
        <p
          role="alert"
          style={{
            color: "var(--color-red)",
            background: "var(--color-red-bg)",
            padding: "12px 14px",
            borderRadius: "var(--radius-sm)",
          }}
        >
          {error}
        </p>
      </div>
    );
  }
  if (!detail) notFound();

  const { league, members } = detail;
  const [{ count: draftOrderRowCount }, { count: draftPickCount }, transactionStats] = await Promise.all([
    admin
      .from("league_draft_order")
      .select("*", { count: "exact", head: true })
      .eq("league_id", league.id),
    admin
      .from("league_draft_picks")
      .select("*", { count: "exact", head: true })
      .eq("league_id", league.id),
    getLeagueTransactionStats(admin, league.id),
  ]);
  const draftTypeLc = String(league.draft_type ?? "").toLowerCase();
  const showDraftOrderAdminTools = draftTypeLc !== "offline";
  const canEditDraftOrderAdmin =
    showDraftOrderAdminTools &&
    (league.draft_status ?? "not_started") === "not_started" &&
    (draftPickCount ?? 0) === 0;
  const [rosterRowsRes, wrestlersRes] = await Promise.all([
    admin
      .from("league_rosters")
      .select("user_id, wrestler_id")
      .eq("league_id", league.id)
      .is("released_at", null),
    admin.from("wrestlers").select("id, name, gender").order("name", { ascending: true }),
  ]);
  const rosterRows = (rosterRowsRes.data ?? []) as { user_id: string; wrestler_id: string }[];
  const wrestlers = (wrestlersRes.data ?? []) as { id: string; name: string | null; gender: string | null }[];
  const wrestlerNameById = new Map<string, string>(wrestlers.map((w) => [w.id, w.name ?? w.id]));
  const wrestlerGenderById = new Map<string, "F" | "M" | null>(
    wrestlers.map((w) => {
      const g = String(w.gender ?? "").trim().toLowerCase();
      return [w.id, g === "female" || g === "f" ? "F" : g === "male" || g === "m" ? "M" : null];
    })
  );
  const rosterByUser = new Map<string, string[]>();
  for (const r of rosterRows) {
    const list = rosterByUser.get(r.user_id) ?? [];
    list.push(r.wrestler_id);
    rosterByUser.set(r.user_id, list);
  }
  const rules = getRosterRulesForLeague(
    members.length,
    league.season_slug ?? null,
    leagueIncludesNxt(league),
    league.league_type ?? null,
    league.slug
  );
  const rosterWarnings: string[] = [];
  if (rules) {
    for (const m of members) {
      const ids = rosterByUser.get(m.user_id) ?? [];
      let female = 0;
      let male = 0;
      for (const id of ids) {
        const g = wrestlerGenderById.get(id) ?? null;
        if (g === "F") female += 1;
        if (g === "M") male += 1;
      }
      if (ids.length !== rules.rosterSize || female < rules.minFemale || male < rules.minMale) {
        rosterWarnings.push(
          `${m.team_name || m.display_name || m.user_id}: ${ids.length}/${rules.rosterSize} (${female}F/${male}M)`
        );
      }
    }
  }

  let standingsSection: ReactNode = null;
  try {
    const memberUserIds = members.map((m) => m.user_id);
    const [pointsByOwner, weeklyMatchups, xpByUserId] = await Promise.all([
      getPointsByOwnerForLeagueWithBonuses(league.id, admin),
      getLeagueWeeklyMatchups(league.id, admin),
      getXpDisplayByUserIds(memberUserIds),
    ]);
    const pointsByUserId = pointsByOwner ?? {};
    const isHeadToHeadRecordStandings = leagueUsesHeadToHeadRecords(league.league_type);
    const weekStarts = getWeeksInRange(
      getEffectiveLeagueStartDate({
        start_date: league.start_date,
        draft_date: league.draft_date,
        end_date: league.end_date,
        season_slug: league.season_slug,
        slug: league.slug,
      }),
      league.end_date ?? ""
    );
    const seededMemberUserIds = await getXpSeededMemberUserIds(memberUserIds, admin);
    const membersMapped: LeagueMember[] = members.map((m) => ({
      id: `lm-${league.id}-${m.user_id}`,
      league_id: league.id,
      user_id: m.user_id,
      role: m.role === "commissioner" ? "commissioner" : "owner",
      joined_at: m.joined_at,
      display_name: m.display_name ?? null,
      team_name: m.team_name ?? null,
      faction_emoji: null,
      manager_avatar_url: null,
      manager_catchphrase: null,
      avatar_url: null,
      placement_status: m.placement_status,
      active_roster_count: m.active_roster_count,
    }));
    const wltByUserId = isHeadToHeadRecordStandings
      ? computeMatchupWltByUserId(
          league.league_type ?? null,
          memberUserIds,
          weeklyMatchups,
          {
            matchupResolver: (week) =>
              getScheduledMatchupsForWeek({
                weekStart: week.weekStart,
                weekStarts,
                memberUserIds,
                seededMemberUserIds,
                maxTeams: league.max_teams ?? null,
                draftStatus: league.draft_status ?? null,
                weeklyResults: weeklyMatchups,
                breakTiedWeeksWithSeasonPoints: salaryCapHeadToHeadBreaksTiesWithSeasonPoints(
                  league.league_type,
                  league.slug
                ),
                leagueSlug: league.slug,
              }),
            breakTiedWeeksWithSeasonPoints: salaryCapHeadToHeadBreaksTiesWithSeasonPoints(
              league.league_type,
              league.slug
            ),
          }
        )
      : {};
    const membersByStandings = [...membersMapped].sort((a, b) => {
      if (isHeadToHeadRecordStandings) {
        const wa = wltByUserId[a.user_id] ?? { w: 0, l: 0, t: 0 };
        const wb = wltByUserId[b.user_id] ?? { w: 0, l: 0, t: 0 };
        if (wb.w !== wa.w) return wb.w - wa.w;
        if (wa.l !== wb.l) return wa.l - wb.l;
        if (wb.t !== wa.t) return wb.t - wa.t;
      }
      return (pointsByUserId[b.user_id] ?? 0) - (pointsByUserId[a.user_id] ?? 0);
    });

    standingsSection = (
      <section style={{ marginBottom: 28 }}>
        <h2 style={{ fontSize: "1.05rem", marginBottom: 8 }}>Standings (verification)</h2>
        <p style={{ color: "var(--color-text-muted)", marginBottom: 14, fontSize: 14, lineHeight: 1.5 }}>
          Computed with the same rules and sort order as the member-facing{" "}
          <Link
            href={`/leagues/${encodeURIComponent(league.slug)}/standings`}
            className="app-link"
            target="_blank"
            rel="noopener noreferrer"
          >
            standings page
          </Link>
          .{" "}
          {isHeadToHeadRecordStandings
            ? "Head-to-Head leagues rank by W-L-D (Win-Loss-Draw) and also show season point totals."
            : "Points are season totals (including weekly win / belt bonuses when the league format applies them)."}{" "}
          Pending-setup members appear here for admin visibility but are excluded from the member-facing standings page.
        </p>
        <LeagueStandingsTable
          members={membersByStandings}
          pointsByUserId={pointsByUserId}
          recordByUserId={wltByUserId}
          showRecordOnly={isHeadToHeadRecordStandings}
          leagueSlug={league.slug}
          xpByUserId={xpByUserId}
        />
      </section>
    );
  } catch (standingsErr) {
    const msg = standingsErr instanceof Error ? standingsErr.message : String(standingsErr);
    standingsSection = (
      <section style={{ marginBottom: 28 }}>
        <h2 style={{ fontSize: "1.05rem", marginBottom: 8 }}>Standings (verification)</h2>
        <p role="alert" style={{ color: "var(--color-red)", fontSize: 14, margin: 0 }}>
          Could not load standings: {msg}
        </p>
      </section>
    );
  }

  return (
    <div style={{ maxWidth: 960 }}>
      <p style={{ marginBottom: 16 }}>
        <Link href="/internal-admin/leagues" className="app-link">
          ← Leagues
        </Link>
        {" · "}
        <Link href={`/leagues/${encodeURIComponent(league.slug)}`} className="app-link" target="_blank" rel="noopener noreferrer">
          Open league (member UI)
        </Link>
        {" · "}
        <Link
          href={`/leagues/${encodeURIComponent(league.slug)}/standings`}
          className="app-link"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open standings (member UI)
        </Link>
        {" · "}
        <Link
          href={`/leagues/${encodeURIComponent(league.slug)}/draft`}
          className="app-link"
          target="_blank"
          rel="noopener noreferrer"
        >
          Open draft page (member UI)
        </Link>
        {leagueUsesSalaryCap(league.league_type) ? (
          <>
            {" · "}
            <Link
              href={`/internal-admin/salary-cap?league=${encodeURIComponent(league.slug)}&scope=all`}
              className="app-link"
            >
              Salary cap values
            </Link>
          </>
        ) : null}
      </p>

      <h1 style={{ fontSize: "1.35rem", margin: "0 0 8px" }}>{league.name}</h1>
      <p style={{ color: "var(--color-text-muted)", marginBottom: 8, fontFamily: "monospace", fontSize: 14 }}>
        /{league.slug} · id {league.id}
      </p>
      <p style={{ color: "var(--color-text-muted)", marginBottom: 24, fontSize: 14 }}>
        <strong style={{ color: "var(--color-text)" }}>
          {String(league.visibility_type ?? "").toLowerCase() === "public" ? "Public" : "Private"}
        </strong>
        {league.public_status ? (
          <>
            {" "}
            · status <span style={{ fontFamily: "monospace" }}>{league.public_status}</span>
          </>
        ) : null}
        {league.is_archived ? (
          <>
            {" "}
            · <strong style={{ color: "#92400e" }}>Archived</strong>
            {league.archived_at ? ` (${league.archived_at.slice(0, 10)})` : ""}
          </>
        ) : null}
        {league.is_inactive && !league.is_archived ? (
          <>
            {" "}
            · <strong style={{ color: "#92400e" }}>Inactive</strong>
            {league.inactivated_at ? ` (${league.inactivated_at.slice(0, 10)})` : ""}
          </>
        ) : null}
        {" "}
        ·{" "}
        {(league.pending_member_count ?? 0) > 0 ? (
          <>
            <strong style={{ color: "var(--color-text)" }}>{league.placed_member_count ?? league.member_count}</strong>{" "}
            placed ·{" "}
            <strong style={{ color: "#92400e" }}>{league.pending_member_count}</strong> pending setup
          </>
        ) : (
          <>
            <strong style={{ color: "var(--color-text)" }}>{league.member_count}</strong>{" "}
            {league.member_count === 1 ? "owner" : "owners"}
          </>
        )}
        {league.max_teams != null ? (
          <>
            {" "}
            (cap {league.max_teams})
          </>
        ) : null}
      </p>
      <p style={{ color: "var(--color-text-muted)", marginBottom: 20, fontSize: 14, lineHeight: 1.55 }}>
        <strong style={{ color: "var(--color-text)" }}>Transactions</strong>
        {transactionStats ? (
          <>
            {" "}
            · FA signings <span style={{ fontFamily: "monospace" }}>{transactionStats.faSignings}</span>
            {" · "}
            drops <span style={{ fontFamily: "monospace" }}>{transactionStats.drops}</span>
            {" · "}
            completed trades <span style={{ fontFamily: "monospace" }}>{transactionStats.completedTrades}</span>
            {" · "}
            roster log events{" "}
            <span style={{ fontFamily: "monospace" }}>{transactionStats.faSignings + transactionStats.drops}</span>
          </>
        ) : (
          <> · (could not load counts)</>
        )}
      </p>
      {review === "approved" ? (
        <p
          role="status"
          style={{
            marginBottom: 16,
            color: "#0d7d0d",
            background: "#e8f7e8",
            border: "1px solid #9ad49a",
            borderRadius: 8,
            padding: "10px 12px",
          }}
        >
          Draft approved. League members can now view rosters.
        </p>
      ) : null}
      {ok ? (
        <p
          role="status"
          style={{
            marginBottom: 16,
            color: "#0d7d0d",
            background: "#e8f7e8",
            border: "1px solid #9ad49a",
            borderRadius: 8,
            padding: "10px 12px",
          }}
        >
          {ok}
        </p>
      ) : null}
      {err ? (
        <p
          role="alert"
          style={{
            marginBottom: 16,
            color: "var(--color-red)",
            background: "var(--color-red-bg)",
            border: "1px solid var(--color-red)",
            borderRadius: 8,
            padding: "10px 12px",
          }}
        >
          {err}
        </p>
      ) : null}
      {review === "note-required" ? (
        <p
          role="alert"
          style={{
            marginBottom: 16,
            color: "#8b5a00",
            background: "#fff8e5",
            border: "1px solid #e0a400",
            borderRadius: 8,
            padding: "10px 12px",
          }}
        >
          Add a review note to approve when roster warnings are present.
        </p>
      ) : null}
      {review === "error" || review === "invalid" ? (
        <p
          role="alert"
          style={{
            marginBottom: 16,
            color: "var(--color-red)",
            background: "var(--color-red-bg)",
            border: "1px solid var(--color-red)",
            borderRadius: 8,
            padding: "10px 12px",
          }}
        >
          Could not approve draft. Refresh and try again.
        </p>
      ) : null}

      <MemberPovQuickNav
        leagueSlug={league.slug}
        members={members.map((m) => ({
          user_id: m.user_id,
          role: m.role,
          team_name: m.team_name ?? null,
          display_name: m.display_name ?? null,
        }))}
      />

      {standingsSection}

      <section style={{ marginBottom: 28 }}>
        <h2 style={{ fontSize: "1.05rem", marginBottom: 12 }}>Details</h2>
        <dl
          style={{
            display: "grid",
            gridTemplateColumns: "140px 1fr",
            gap: "8px 16px",
            fontSize: 14,
            margin: 0,
          }}
        >
          <dt style={{ color: "var(--color-text-muted)" }}>Commissioner</dt>
          <dd style={{ margin: 0 }}>
            {league.commissioner_display_name ?? "—"}{" "}
            <code style={{ fontSize: 12, opacity: 0.9 }}>{league.commissioner_id}</code>
          </dd>
          <dt style={{ color: "var(--color-text-muted)" }}>Season window</dt>
          <dd style={{ margin: 0 }}>
            {league.start_date ?? "—"} → {league.end_date ?? "—"}
            {!league.is_archived && league.end_date ? (
              <span style={{ display: "block", fontSize: 12, opacity: 0.85, marginTop: 2 }}>
                Auto-archive on/after{" "}
                {addDaysToYmd(String(league.end_date).slice(0, 10), LEAGUE_AUTO_ARCHIVE_DAYS_AFTER_END)}
                {" "}
                ({LEAGUE_AUTO_ARCHIVE_DAYS_AFTER_END} days after end; requires champion placement)
              </span>
            ) : null}
          </dd>
          <dt style={{ color: "var(--color-text-muted)" }}>Season slug</dt>
          <dd style={{ margin: 0 }}>{league.season_slug ?? "—"}</dd>
          <dt style={{ color: "var(--color-text-muted)" }}>Draft date</dt>
          <dd style={{ margin: 0 }}>{league.draft_date ?? "—"}</dd>
          <dt style={{ color: "var(--color-text-muted)" }}>Draft status</dt>
          <dd style={{ margin: 0 }}>
            {league.draft_status === "ready_for_review"
              ? "Ready for review"
              : league.draft_status === "in_progress"
                ? "In progress"
                : league.draft_status === "completed"
                  ? "Completed (approved)"
                  : league.draft_status ?? "not_started"}
          </dd>
          <dt style={{ color: "var(--color-text-muted)" }}>Draft type</dt>
          <dd style={{ margin: 0 }}>{draftTypeLabel(league.draft_type)}</dd>
          <dt style={{ color: "var(--color-text-muted)" }}>Pick order</dt>
          <dd style={{ margin: 0 }}>
            {(league.draft_order_method ?? "random_one_hour_before") === "manual_by_gm"
              ? "Manual (GM)"
              : "Randomize ~1h before draft"}
            {" · "}
            <strong>{draftOrderRowCount ?? 0}</strong> slots in <code>league_draft_order</code>
          </dd>
          <dt style={{ color: "var(--color-text-muted)" }}>Format</dt>
          <dd style={{ margin: 0 }}>
            {league.league_type ?? "—"}
            {league.max_teams != null ? ` · max ${league.max_teams} teams` : ""}
          </dd>
          <dt style={{ color: "var(--color-text-muted)" }}>Include NXT</dt>
          <dd style={{ margin: 0 }}>{league.include_nxt ? "Yes" : "No"}</dd>
          <dt style={{ color: "var(--color-text-muted)" }}>Created</dt>
          <dd style={{ margin: 0 }}>{league.created_at}</dd>
        </dl>
      </section>

      {showDraftOrderAdminTools ? (
        <section style={{ marginBottom: 28 }}>
          <h2 style={{ fontSize: "1.05rem", marginBottom: 10 }}>Draft order (site admin)</h2>
          <p style={{ color: "var(--color-text-muted)", marginBottom: 12, fontSize: 14, lineHeight: 1.5 }}>
            Before the draft starts only: clear all pick slots, or build a new random snake order from current members
            (same logic as the pre-draft randomizer). After picks exist, use the GM &quot;restart draft&quot; flow on the member
            draft page instead.
          </p>

          <div style={{ marginBottom: 16 }}>
            <p style={{ margin: "0 0 8px", fontSize: 14, color: "var(--color-text-muted)" }}>
              <strong>Restart draft</strong> — clears all picks, all rosters, and user draft state; rotates to a fresh
              draft run ID; preserves draft order. Use this when a draft is stuck or needs a clean retry.
            </p>
            <details style={{ display: "inline-block" }}>
              <summary
                style={{
                  cursor: "pointer",
                  display: "inline-block",
                  padding: "6px 14px",
                  background: "#7f1d1d",
                  color: "#fff",
                  borderRadius: 6,
                  fontSize: 14,
                  fontWeight: 600,
                  userSelect: "none",
                }}
              >
                Restart draft (clear picks + rosters)
              </summary>
              <div style={{ marginTop: 10, padding: "10px 12px", border: "1px solid #fca5a5", borderRadius: 6, background: "#fef2f2", maxWidth: 480 }}>
                <p style={{ margin: "0 0 10px", fontSize: 13, color: "#7f1d1d" }}>
                  This will permanently delete all picks and rosters for <strong>{league.slug}</strong>. Draft order is preserved. Are you sure?
                </p>
                <form action={adminRestartDraftAction}>
                  <input type="hidden" name="leagueId" value={league.id} />
                  <input type="hidden" name="leagueSlug" value={league.slug} />
                  <button type="submit" className="admin-article-submit" style={{ background: "#7f1d1d", color: "#fff" }}>
                    Yes, restart draft
                  </button>
                </form>
              </div>
            </details>
          </div>

          {canEditDraftOrderAdmin ? (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "flex-start" }}>
              <form action={adminClearDraftOrderAction}>
                <input type="hidden" name="leagueId" value={league.id} />
                <input type="hidden" name="leagueSlug" value={league.slug} />
                <button type="submit" className="admin-article-submit">
                  Clear draft order
                </button>
              </form>
              <form action={adminRedrawDraftOrderAction}>
                <input type="hidden" name="leagueId" value={league.id} />
                <input type="hidden" name="leagueSlug" value={league.slug} />
                <button type="submit" className="admin-article-submit">
                  Randomize draft order (new draw)
                </button>
              </form>
            </div>
          ) : (
            <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: 14 }}>
              {(draftPickCount ?? 0) > 0
                ? "Disabled: this league already has draft picks."
                : league.draft_status !== "not_started"
                  ? `Disabled while draft status is ${league.draft_status ?? "—"} (not not_started).`
                  : "Draft order tools unavailable."}
            </p>
          )}
          <p style={{ margin: "12px 0 0", fontSize: 13, color: "var(--color-text-muted)" }}>
            Current: <strong>{draftOrderRowCount ?? 0}</strong> order rows · <strong>{draftPickCount ?? 0}</strong> picks
            recorded
          </p>
        </section>
      ) : null}

      <section>
        <h2 style={{ fontSize: "1.05rem", marginBottom: 12 }}>
          Members ({members.length}
          {(league.pending_member_count ?? 0) > 0 ? ` · ${league.pending_member_count} pending setup` : ""})
        </h2>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
            <thead>
              <tr style={{ borderBottom: "1px solid var(--color-border)", textAlign: "left" }}>
                <th style={{ padding: "10px 8px" }}>Role</th>
                <th style={{ padding: "10px 8px" }}>Placement</th>
                <th style={{ padding: "10px 8px" }}>Team / name</th>
                <th style={{ padding: "10px 8px" }}>User id</th>
                <th style={{ padding: "10px 8px" }}>Joined</th>
                <th style={{ padding: "10px 8px" }}>Active roster</th>
                <th style={{ padding: "10px 8px" }}>Draft prefs</th>
                <th style={{ padding: "10px 8px" }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.user_id} style={{ borderBottom: "1px solid var(--color-border)" }}>
                  <td style={{ padding: "10px 8px" }}>{m.role}</td>
                  <td style={{ padding: "10px 8px" }}>
                    {m.placement_label === "—" ? (
                      "—"
                    ) : (
                      <SimpleStatusSpan
                        label={m.placement_label}
                        tone={m.placement_label === "Pending setup" ? "pending" : "approved"}
                      />
                    )}
                  </td>
                  <td style={{ padding: "10px 8px" }}>
                    <strong>{m.team_name || m.display_name || "—"}</strong>
                    {m.team_name && m.display_name ? (
                      <span style={{ display: "block", color: "var(--color-text-muted)", fontSize: 13 }}>{m.display_name}</span>
                    ) : null}
                  </td>
                  <td style={{ padding: "10px 8px", fontFamily: "monospace", fontSize: 12 }}>{m.user_id}</td>
                  <td style={{ padding: "10px 8px", color: "var(--color-text-muted)" }}>{m.joined_at.slice(0, 10)}</td>
                  <td style={{ padding: "10px 8px" }}>{m.active_roster_count}</td>
                  <td style={{ padding: "10px 8px" }}>{m.has_draft_preferences ? "Set" : "Not set"}</td>
                  <td style={{ padding: "10px 8px" }}>
                    <form action={adminRemoveUserFromLeagueAction}>
                      <input type="hidden" name="leagueId" value={league.id} />
                      <input type="hidden" name="leagueSlug" value={league.slug} />
                      <input type="hidden" name="userId" value={m.user_id} />
                      <button type="submit" className="admin-article-submit" style={{ padding: "4px 8px", fontSize: 12 }}>
                        Remove
                      </button>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {isBeatTheFoundersLeagueSlug(league.slug) ? (
        <BeatTheFoundersInvites leagueId={league.id} leagueSlug={league.slug} />
      ) : null}

      <section style={{ marginTop: 28 }}>
        <h2 style={{ fontSize: "1.05rem", marginBottom: 12 }}>Membership admin tools</h2>
        <div style={{ display: "grid", gap: 14 }}>
          <form action={adminAddUserToLeagueAction} style={{ border: "1px solid var(--color-border)", borderRadius: 8, padding: 12, display: "grid", gap: 8, maxWidth: 620 }}>
            <input type="hidden" name="leagueId" value={league.id} />
            <input type="hidden" name="leagueSlug" value={league.slug} />
            <label>
              <div style={{ marginBottom: 4 }}>Add user (user id or email)</div>
              <input className="admin-article-input" name="userInput" required placeholder="uuid or user@email.com" />
            </label>
            <label>
              <div style={{ marginBottom: 4 }}>Role</div>
              <select className="admin-article-input" name="role" defaultValue="owner">
                <option value="owner">Owner</option>
                <option value="commissioner">Commissioner</option>
              </select>
            </label>
            <button type="submit" className="admin-article-submit" style={{ width: "fit-content" }}>
              Add member
            </button>
          </form>

          <form action={adminMoveUserToLeagueAction} style={{ border: "1px solid var(--color-border)", borderRadius: 8, padding: 12, display: "grid", gap: 8, maxWidth: 620 }}>
            <input type="hidden" name="sourceLeagueId" value={league.id} />
            <input type="hidden" name="sourceLeagueSlug" value={league.slug} />
            <label>
              <div style={{ marginBottom: 4 }}>User id to move</div>
              <input className="admin-article-input" name="userId" required placeholder="User id from member list" />
            </label>
            <label>
              <div style={{ marginBottom: 4 }}>Target league slug</div>
              <input className="admin-article-input" name="targetLeagueSlug" required placeholder="r2summer-2" />
            </label>
            <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: 13 }}>
              Move removes the user from this league, adds them as owner to target, clears source draft prefs, and closes
              active source roster stints.
            </p>
            <button type="submit" className="admin-article-submit" style={{ width: "fit-content" }}>
              Move member to another league
            </button>
          </form>

          <form action={adminBulkMoveMembersAction} style={{ border: "1px solid var(--color-border)", borderRadius: 8, padding: 12, display: "grid", gap: 8, maxWidth: 620 }}>
            <input type="hidden" name="sourceLeagueId" value={league.id} />
            <input type="hidden" name="sourceLeagueSlug" value={league.slug} />
            <label>
              <div style={{ marginBottom: 4 }}>Bulk move target league slug</div>
              <input className="admin-article-input" name="targetLeagueSlug" required placeholder="r2summer-2" />
            </label>
            <label>
              <div style={{ marginBottom: 4 }}>Max members to move (1-32)</div>
              <input className="admin-article-input" name="maxMoves" type="number" min={1} max={32} defaultValue={6} />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input type="checkbox" name="includeCommissioner" />
              <span>Include commissioner in bulk move</span>
            </label>
            <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: 13 }}>
              Safeguards: respects target league cap, avoids duplicates, and won&apos;t orphan commissioner.
            </p>
            <button type="submit" className="admin-article-submit" style={{ width: "fit-content" }}>
              Bulk move members
            </button>
          </form>
        </div>
      </section>
      <section style={{ marginTop: 28 }}>
        <h2 style={{ fontSize: "1.05rem", marginBottom: 10 }}>Run autopick (site admin)</h2>
        <p style={{ color: "var(--color-text-muted)", marginBottom: 12, fontSize: 14, lineHeight: 1.5 }}>
          Runs the full autopick in the background (no live draft room). Members do not see rosters until status is{" "}
          <strong>ready for review</strong> and an admin <strong>approves</strong> below. Only one autopick may be{" "}
          <strong>in progress</strong> at a time across the site; the scheduled cron also starts at most one new draft
          per run.
        </p>
        {String(league.draft_type ?? "").toLowerCase() === "autopick" && league.draft_status === "not_started" ? (
          <form action={adminRunAutopickDraftAction} style={{ display: "flex", flexDirection: "column", gap: 10, maxWidth: 640 }}>
            <input type="hidden" name="leagueId" value={league.id} />
            <input type="hidden" name="leagueSlug" value={league.slug} />
            {(league.draft_order_method ?? "random_one_hour_before") === "manual_by_gm" && (draftOrderRowCount ?? 0) === 0 ? (
              <p role="alert" style={{ margin: 0, color: "#92400e", fontSize: 14 }}>
                Pick order is empty. The commissioner must set round-1 / full order before you can run autopick.
              </p>
            ) : (
              <>
                <RunAutopickSubmitButton />
                <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: 13 }}>
                  After you click, this can take ~10-30 seconds for larger leagues. The page will reload with a
                  success or error banner.
                </p>
              </>
            )}
          </form>
        ) : String(league.draft_type ?? "").toLowerCase() === "autopick" && league.draft_status === "in_progress" ? (
          <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: 14 }}>
            Autopick is in progress. Refresh this page or call the scheduled-drafts cron with <code>CRON_SECRET</code> to
            advance picks if it does not finish in one request.
          </p>
        ) : String(league.draft_type ?? "").toLowerCase() !== "autopick" ? (
          <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: 14 }}>This league is not an autopick league.</p>
        ) : (
          <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: 14 }}>
            Autopick has already finished or been approved (status: {league.draft_status ?? "—"}).
          </p>
        )}
      </section>

      <section style={{ marginTop: 28 }}>
        <h2 style={{ fontSize: "1.05rem", marginBottom: 10 }}>Draft review &amp; approve</h2>
        <p style={{ color: "var(--color-text-muted)", marginBottom: 12 }}>
          Status:{" "}
          <strong>
            {league.draft_status === "ready_for_review" ? "Ready for review" : league.draft_status ?? "not_started"}
          </strong>
          . Drafts auto-approve when roster validation passes; this queue is only for failed automatic checks (or
          offline drafts that still need a finalize).
        </p>
        {league.draft_status === "ready_for_review" ? (
          <>
            {rosterWarnings.length > 0 && (
              <div
                style={{
                  border: "1px solid #e0a400",
                  background: "#fff8e5",
                  color: "#8b5a00",
                  borderRadius: 8,
                  padding: "10px 12px",
                  marginBottom: 12,
                }}
              >
                <p style={{ margin: "0 0 6px", fontWeight: 600 }}>
                  Warning: one or more rosters do not meet size/minimum requirements.
                </p>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {rosterWarnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
                <p style={{ margin: "8px 0 0", fontSize: 13 }}>
                  You can still approve, but add a note.
                </p>
              </div>
            )}
            <form action={adminApproveDraftReviewAction} style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 640 }}>
              <input type="hidden" name="leagueId" value={league.id} />
              <input type="hidden" name="leagueSlug" value={league.slug} />
              <textarea
                name="reviewNote"
                rows={3}
                placeholder={rosterWarnings.length > 0 ? "Required note when approving with warnings…" : "Optional review note…"}
                className="admin-article-input"
                style={{ width: "100%" }}
              />
              <button type="submit" className="admin-article-submit" style={{ width: "fit-content" }}>
                Approve draft
              </button>
            </form>
          </>
        ) : league.draft_status === "completed" ? (
          <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: 14 }}>
            Draft is approved. League members can view rosters and scoring.
          </p>
        ) : draftTypeLc === "offline" ? (
          <div style={{ display: "grid", gap: 12, maxWidth: 640 }}>
            <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: 14, lineHeight: 1.5 }}>
              Offline drafts do not auto-finish with picks. After the GM enters rosters, they finalize on Manage Rosters —
              or use the button below. Clean rosters auto-approve; validation errors stay in ready for review.
            </p>
            {rosterWarnings.length > 0 ? (
              <p style={{ margin: 0, fontSize: 14, color: "#92400e" }}>
                {rosterWarnings.length} roster warning(s) — finalize will queue admin review, or approve with a note now.
              </p>
            ) : null}
            <form action={adminMarkOfflineDraftReadyForReviewAction}>
              <input type="hidden" name="leagueId" value={league.id} />
              <input type="hidden" name="leagueSlug" value={league.slug} />
              <button type="submit" className="admin-article-submit" style={{ width: "fit-content" }}>
                Finalize offline draft (auto-approve if valid)
              </button>
            </form>
            <form action={adminApproveDraftReviewAction} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              <input type="hidden" name="leagueId" value={league.id} />
              <input type="hidden" name="leagueSlug" value={league.slug} />
              <textarea
                name="reviewNote"
                rows={2}
                placeholder={
                  rosterWarnings.length > 0
                    ? "Required note to approve offline draft with roster warnings…"
                    : "Optional note — approve offline draft now (skips ready-for-review)"
                }
                className="admin-article-input"
                style={{ width: "100%" }}
              />
              <button type="submit" className="admin-article-submit" style={{ width: "fit-content" }}>
                Approve offline draft now
              </button>
            </form>
          </div>
        ) : (
          <p style={{ margin: 0, color: "var(--color-text-muted)", fontSize: 14 }}>
            Approve appears here only when automatic roster validation failed after a draft finished (status{" "}
            <strong>ready for review</strong>). Clean drafts auto-complete without admin action.
          </p>
        )}
      </section>

      <section style={{ marginTop: 28 }}>
        <h2 style={{ fontSize: "1.05rem", marginBottom: 12 }}>Roster corrections</h2>
        {members.map((m) => {
          const ids = rosterByUser.get(m.user_id) ?? [];
          const label = m.team_name || m.display_name || m.user_id;
          return (
            <div key={m.user_id} style={{ border: "1px solid var(--color-border)", borderRadius: 8, padding: 12, marginBottom: 12 }}>
              <p style={{ margin: "0 0 8px", fontWeight: 600 }}>{label}</p>
              <ul style={{ margin: "0 0 8px", paddingLeft: 18 }}>
                {ids.length === 0 ? (
                  <li style={{ color: "var(--color-text-muted)" }}>No active wrestlers.</li>
                ) : (
                  ids.map((wid) => (
                    <li key={`${m.user_id}-${wid}`} style={{ marginBottom: 6 }}>
                      {wrestlerNameById.get(wid) ?? wid}
                      <form action={adminRemoveRosterEntryAction} style={{ display: "inline-block", marginLeft: 8 }}>
                        <input type="hidden" name="leagueId" value={league.id} />
                        <input type="hidden" name="leagueSlug" value={league.slug} />
                        <input type="hidden" name="userId" value={m.user_id} />
                        <input type="hidden" name="wrestlerId" value={wid} />
                        <button type="submit" className="admin-article-submit" style={{ padding: "2px 8px", fontSize: 12 }}>
                          Remove
                        </button>
                      </form>
                    </li>
                  ))
                )}
              </ul>
              <form action={adminAddRosterEntryAction} style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                <input type="hidden" name="leagueId" value={league.id} />
                <input type="hidden" name="leagueSlug" value={league.slug} />
                <input type="hidden" name="userId" value={m.user_id} />
                <select name="wrestlerId" className="admin-article-input" defaultValue="" style={{ minWidth: 240 }}>
                  <option value="" disabled>
                    Add wrestler…
                  </option>
                  {wrestlers.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name ?? w.id}
                    </option>
                  ))}
                </select>
                <button type="submit" className="admin-article-submit">
                  Add
                </button>
              </form>
            </div>
          );
        })}
      </section>

      <section style={{ marginTop: 28 }}>
        <h2 style={{ fontSize: "1.05rem", marginBottom: 12 }}>Lifecycle admin</h2>
        <p style={{ margin: "0 0 12px", color: "var(--color-text-muted)", maxWidth: 620, fontSize: 14, lineHeight: 1.5 }}>
          Completed seasons auto-archive <strong>{LEAGUE_AUTO_ARCHIVE_DAYS_AFTER_END} days</strong> after their end date
          (Pacific), once a champion placement exists. Private leagues that never reach the format minimum of owners or
          never complete a draft become <strong>inactive after {PRIVATE_LEAGUE_INACTIVE_AFTER_DAYS} days</strong> and
          auto-archive after <strong>{PRIVATE_LEAGUE_ABANDON_ARCHIVE_AFTER_DAYS} days</strong> from creation.
        </p>
        <div style={{ display: "grid", gap: 14 }}>
          {league.is_inactive && !league.is_archived ? (
            <form
              action={adminClearInactiveLeagueAction}
              style={{ border: "1px solid var(--color-border)", borderRadius: 8, padding: 12, display: "grid", gap: 8, maxWidth: 620 }}
            >
              <input type="hidden" name="leagueId" value={league.id} />
              <input type="hidden" name="leagueSlug" value={league.slug} />
              <p style={{ margin: 0, color: "var(--color-text-muted)" }}>
                This private league is marked inactive (underfilled or draft never completed). Clearing inactive returns
                it to the Active list; the daily cron will mark it inactive again if it still hasn&apos;t fully started
                after the grace period.
              </p>
              <button type="submit" className="admin-article-submit" style={{ width: "fit-content" }}>
                Clear inactive flag
              </button>
            </form>
          ) : null}
          <form action={league.is_archived ? adminUnarchiveLeagueAction : adminArchiveLeagueAction} style={{ border: "1px solid var(--color-border)", borderRadius: 8, padding: 12, display: "grid", gap: 8, maxWidth: 620 }}>
            <input type="hidden" name="leagueId" value={league.id} />
            <input type="hidden" name="leagueSlug" value={league.slug} />
            {league.is_archived ? (
              <p style={{ margin: 0, color: "var(--color-text-muted)" }}>
                Archived leagues are hidden from normal user league lists and nav, but preserved for history. Unarchiving
                also clears the inactive flag.
              </p>
            ) : (
              <label>
                <div style={{ marginBottom: 4 }}>Archive reason</div>
                <input className="admin-article-input" name="reason" required placeholder="Season complete; hide from active lists" />
              </label>
            )}
            <button type="submit" className="admin-article-submit" style={{ width: "fit-content" }}>
              {league.is_archived ? "Unarchive league" : "Archive league"}
            </button>
          </form>

          <form action={adminDeleteLeagueAction} style={{ border: "1px solid #fecaca", borderRadius: 8, padding: 12, display: "grid", gap: 8, maxWidth: 620, background: "#fff7f7" }}>
            <input type="hidden" name="leagueId" value={league.id} />
            <input type="hidden" name="leagueSlug" value={league.slug} />
            <label>
              <div style={{ marginBottom: 4 }}>Delete reason (required)</div>
              <input className="admin-article-input" name="reason" required placeholder="Duplicate test league" />
            </label>
            <label>
              <div style={{ marginBottom: 4 }}>Type league slug to confirm</div>
              <input className="admin-article-input" name="confirmSlug" required placeholder={league.slug} />
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <input type="checkbox" name="forceDelete" />
              <span>Force delete even when multiple members exist (after review)</span>
            </label>
            <p style={{ margin: 0, color: "#991b1b", fontSize: 13 }}>
              Permanent action. If this league has important history, archive it instead.
            </p>
            <button type="submit" className="admin-article-submit" style={{ width: "fit-content", background: "#b91c1c" }}>
              Delete league permanently
            </button>
          </form>
        </div>
      </section>
    </div>
  );
}
