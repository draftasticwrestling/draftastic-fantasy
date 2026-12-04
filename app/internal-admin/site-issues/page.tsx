import type { CSSProperties } from "react";
import Link from "next/link";
import { getServiceRoleClient } from "@/lib/internalAdmin/serviceClient";
import { listSiteIssues, type SiteIssueReport } from "@/lib/siteIssues";
import { siteIssueKindLabel } from "@/lib/siteIssueKinds";
import styles from "../internal-admin.module.css";

export const metadata = {
  title: "Site issues — Site admin",
};

const WINDOWS = [
  { id: "24h", label: "Last 24 hours", ms: 24 * 60 * 60 * 1000 },
  { id: "7d", label: "Last 7 days", ms: 7 * 24 * 60 * 60 * 1000 },
  { id: "30d", label: "Last 30 days", ms: 30 * 24 * 60 * 60 * 1000 },
] as const;

type WindowId = (typeof WINDOWS)[number]["id"];

function parseWindow(raw: string | undefined): WindowId {
  if (raw === "24h" || raw === "30d") return raw;
  return "7d";
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-US", {
    timeZone: "America/Los_Angeles",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
}

function cardStyle(): CSSProperties {
  return {
    border: "1px solid var(--color-border)",
    borderRadius: 10,
    padding: "12px 14px",
    background: "var(--color-bg-card)",
  };
}

export default async function SiteIssuesPage({
  searchParams,
}: {
  searchParams: Promise<{ window?: string; q?: string }>;
}) {
  const { window: windowRaw, q = "" } = await searchParams;
  const windowId = parseWindow(windowRaw);
  const windowDef = WINDOWS.find((item) => item.id === windowId) ?? WINDOWS[1];
  const query = q.trim().toLowerCase();
  const admin = getServiceRoleClient();

  if (!admin) {
    return (
      <div>
        <h1 className={styles.pageTitle}>Site issues</h1>
        <p style={{ color: "var(--color-text-muted)", maxWidth: 560 }}>
          Set <code>SUPABASE_SERVICE_ROLE_KEY</code> to read issue reports.
        </p>
      </div>
    );
  }

  const since = new Date(Date.now() - windowDef.ms).toISOString();
  const { rows, error } = await listSiteIssues(admin, since);
  const userIds = [...new Set(rows.map((row) => row.userId).filter((id): id is string => Boolean(id)))];
  const names = new Map<string, string>();
  const emails = new Map<string, string>();
  if (userIds.length > 0) {
    const { data: profiles } = await admin.from("profiles").select("id, display_name").in("id", userIds);
    for (const profile of (profiles ?? []) as { id: string; display_name?: string | null }[]) {
      const name = profile.display_name?.trim();
      if (name) names.set(profile.id, name);
    }
    await Promise.all(
      userIds.slice(0, 80).map(async (id) => {
        const { data } = await admin.auth.admin.getUserById(id);
        const email = data.user?.email?.trim();
        if (email) emails.set(id, email);
        const meta = data.user?.user_metadata as { display_name?: string } | undefined;
        if (!names.has(id) && meta?.display_name?.trim()) names.set(id, meta.display_name.trim());
      })
    );
  }

  const personLabel = (row: SiteIssueReport) => {
    if (!row.userId) return "Signed out";
    return names.get(row.userId) || emails.get(row.userId) || "Member";
  };

  const filtered = query
    ? rows.filter((row) => {
        const haystack = [
          row.path,
          row.section ?? "",
          row.message ?? "",
          row.digest ?? "",
          personLabel(row),
          emails.get(row.userId ?? "") ?? "",
        ]
          .join(" ")
          .toLowerCase();
        return haystack.includes(query);
      })
    : rows;

  const signedOut = filtered.filter((row) => !row.userId).length;
  const people = new Set(filtered.map((row) => row.userId).filter(Boolean)).size;
  const pages = new Set(filtered.map((row) => row.path)).size;

  const byPlace = new Map<
    string,
    { path: string; kind: string; section: string | null; count: number; lastAt: string; message: string | null }
  >();
  for (const row of filtered) {
    const key = `${row.kind}|${row.section ?? ""}|${row.path}`;
    const current = byPlace.get(key);
    if (!current) {
      byPlace.set(key, {
        path: row.path,
        kind: row.kind,
        section: row.section,
        count: 1,
        lastAt: row.occurredAt,
        message: row.message,
      });
    } else {
      current.count += 1;
    }
  }
  const places = [...byPlace.values()].sort((a, b) => b.count - a.count || b.lastAt.localeCompare(a.lastAt));

  const hrefFor = (nextWindow: WindowId, keepQuery = true) => {
    const params = new URLSearchParams();
    if (nextWindow !== "7d") params.set("window", nextWindow);
    if (keepQuery && q.trim()) params.set("q", q.trim());
    const text = params.toString();
    return text ? `/internal-admin/site-issues?${text}` : "/internal-admin/site-issues";
  };

  return (
    <div>
      <h1 className={styles.pageTitle}>Site issues</h1>
      <p style={{ color: "var(--color-text-muted)", maxWidth: 680, marginTop: 0 }}>
        When a visitor hits a broken page, a save or join that does not go through, a section that fails while the rest
        of the page stays up, or a draft that stalls, that visit is recorded here with the page and who was signed in.
      </p>

      <nav aria-label="Time period" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 16 }}>
        {WINDOWS.map((item) => {
          const active = item.id === windowId;
          return (
            <Link
              key={item.id}
              href={hrefFor(item.id)}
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
              {item.label}
            </Link>
          );
        })}
      </nav>

      {error ? (
        <p style={{ color: "var(--color-text-muted)" }}>Could not load site issues. {error}</p>
      ) : (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
              gap: 10,
              marginBottom: 16,
            }}
          >
            <div style={cardStyle()}>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13 }}>Reports</div>
              <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.2, marginTop: 4 }}>{filtered.length}</div>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13, marginTop: 4 }}>{windowDef.label}</div>
            </div>
            <div style={cardStyle()}>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13 }}>People</div>
              <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.2, marginTop: 4 }}>{people}</div>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13, marginTop: 4 }}>
                {signedOut === 1 ? "1 signed-out visit" : `${signedOut} signed-out visits`}
              </div>
            </div>
            <div style={cardStyle()}>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13 }}>Pages</div>
              <div style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.2, marginTop: 4 }}>{pages}</div>
              <div style={{ color: "var(--color-text-muted)", fontSize: 13, marginTop: 4 }}>Distinct paths</div>
            </div>
          </div>

          <form method="get" action="/internal-admin/site-issues" style={{ display: "flex", flexWrap: "wrap", gap: 10, marginBottom: 16 }}>
            {windowId !== "7d" ? <input type="hidden" name="window" value={windowId} /> : null}
            <label style={{ flex: "1 1 220px", minWidth: 180 }}>
              <input
                type="search"
                name="q"
                defaultValue={q}
                placeholder="Page, person, or message"
                aria-label="Search site issues"
                className="app-input"
                style={{ width: "100%" }}
              />
            </label>
            <button type="submit" className="app-button">
              Search
            </button>
            {q.trim() ? (
              <Link href={hrefFor(windowId, false)} className="app-link" style={{ alignSelf: "center", fontSize: 14 }}>
                Clear
              </Link>
            ) : null}
          </form>

          <section style={{ ...cardStyle(), marginBottom: 16 }}>
            <h2 style={{ margin: "0 0 12px", fontSize: "1.05rem" }}>Where it happens</h2>
            {places.length === 0 ? (
              <p style={{ color: "var(--color-text-muted)", margin: 0 }}>No issues in {windowDef.label.toLowerCase()}.</p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid var(--color-border)", textAlign: "left" }}>
                      <th style={{ padding: "8px 6px" }}>Page</th>
                      <th style={{ padding: "8px 6px" }}>Issue</th>
                      <th style={{ padding: "8px 6px" }}>Where on the page</th>
                      <th style={{ padding: "8px 6px" }}>Times</th>
                      <th style={{ padding: "8px 6px" }}>Last seen</th>
                      <th style={{ padding: "8px 6px" }}>Latest message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {places.map((place) => (
                      <tr key={`${place.kind}|${place.path}`} style={{ borderBottom: "1px solid var(--color-border)" }}>
                        <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>{place.path}</td>
                        <td style={{ padding: "8px 6px" }}>{siteIssueKindLabel(place.kind)}</td>
                        <td style={{ padding: "8px 6px" }}>{place.section || "—"}</td>
                        <td style={{ padding: "8px 6px" }}>{place.count}</td>
                        <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>{formatWhen(place.lastAt)}</td>
                        <td style={{ padding: "8px 6px" }}>{place.message || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section style={cardStyle()}>
            <h2 style={{ margin: "0 0 12px", fontSize: "1.05rem" }}>Recent reports</h2>
            {filtered.length === 0 ? (
              <p style={{ color: "var(--color-text-muted)", margin: 0 }}>Nothing to show.</p>
            ) : (
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
                  <thead>
                    <tr style={{ borderBottom: "1px solid var(--color-border)", textAlign: "left" }}>
                      <th style={{ padding: "8px 6px" }}>When</th>
                      <th style={{ padding: "8px 6px" }}>Who</th>
                      <th style={{ padding: "8px 6px" }}>Where</th>
                      <th style={{ padding: "8px 6px" }}>Issue</th>
                      <th style={{ padding: "8px 6px" }}>Where on the page</th>
                      <th style={{ padding: "8px 6px" }}>Message</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice(0, 100).map((row) => (
                      <tr key={row.id} style={{ borderBottom: "1px solid var(--color-border)" }}>
                        <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>{formatWhen(row.occurredAt)}</td>
                        <td style={{ padding: "8px 6px" }}>
                          <div>{personLabel(row)}</div>
                          {row.userId && emails.get(row.userId) ? (
                            <div style={{ color: "var(--color-text-muted)", fontSize: 12 }}>{emails.get(row.userId)}</div>
                          ) : null}
                        </td>
                        <td style={{ padding: "8px 6px", whiteSpace: "nowrap" }}>{row.path}</td>
                        <td style={{ padding: "8px 6px" }}>{siteIssueKindLabel(row.kind)}</td>
                        <td style={{ padding: "8px 6px" }}>{row.section || "—"}</td>
                        <td style={{ padding: "8px 6px" }}>{row.message || row.digest || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {filtered.length > 100 ? (
              <p style={{ color: "var(--color-text-muted)", fontSize: 13, marginBottom: 0 }}>
                Showing the latest 100 of {filtered.length} reports.
              </p>
            ) : null}
          </section>
        </>
      )}
    </div>
  );
}
