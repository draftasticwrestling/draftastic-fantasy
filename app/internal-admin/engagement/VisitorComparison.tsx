import type { VisitorComparisonReport } from "@/lib/internalAdmin/engagementAudience";

function cell(value: number): string {
  return value.toLocaleString("en-US");
}

function PathList({ rows, empty }: { rows: { path: string; views: number }[]; empty: string }) {
  if (rows.length === 0) {
    return <p style={{ color: "var(--color-text-muted)", fontSize: 13, margin: "8px 0 0" }}>{empty}</p>;
  }
  return (
    <ol style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13 }}>
      {rows.map((row) => (
        <li key={row.path} style={{ marginBottom: 4 }}>
          <span style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace" }}>{row.path}</span>
          <span style={{ color: "var(--color-text-muted)" }}> · {cell(row.views)}</span>
        </li>
      ))}
    </ol>
  );
}

export function VisitorComparison({ report }: { report: VisitorComparisonReport }) {
  const rows: { label: string; signed: number; anon: number }[] = [
    { label: "People", signed: report.signedIn.people, anon: report.anonymous.people },
    { label: "Page views", signed: report.signedIn.pageViews, anon: report.anonymous.pageViews },
    { label: "Results views", signed: report.signedIn.results, anon: report.anonymous.results },
    { label: "Article reads", signed: report.signedIn.articles, anon: report.anonymous.articles },
  ];
  const areaOrder = ["Results", "Article pages", "Wrestlers", "Leagues", "How it works", "Home and play", "Other pages"];
  const areaRows = areaOrder
    .map((label) => ({
      label,
      signed: report.signedIn.areas.find((item) => item.label === label)?.views ?? 0,
      anon: report.anonymous.areas.find((item) => item.label === label)?.views ?? 0,
    }))
    .filter((row) => row.signed > 0 || row.anon > 0);

  const asiaViews = report.asiaSignedInViews + report.asiaAnonymousViews;
  const asiaPeople = report.asiaSignedInPeople + report.asiaAnonymousPeople;

  return (
    <section
      style={{
        border: "1px solid var(--color-border)",
        borderRadius: 10,
        padding: "14px 16px",
        background: "var(--color-bg-card)",
        marginBottom: 16,
      }}
    >
      <h2 style={{ margin: "0 0 6px", fontSize: "1.05rem" }}>Signed in and not signed in</h2>
      <p style={{ color: "var(--color-text-muted)", fontSize: 13, margin: "0 0 12px", maxWidth: 760 }}>
        Page views are browser visits. Known crawlers are left out, and visits tagged with an Asia country are
        listed underneath. Article reads already include earlier anonymous readers. Other anonymous pages,
        including results, are counted from this change forward. Country is recorded when the host sends it, so
        older visits stay in the main totals.
      </p>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
          <thead>
            <tr style={{ borderBottom: "1px solid var(--color-border)", textAlign: "left" }}>
              <th style={{ padding: "8px 6px" }} />
              <th style={{ padding: "8px 6px" }}>Signed in</th>
              <th style={{ padding: "8px 6px" }}>Not signed in</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label} style={{ borderBottom: "1px solid var(--color-border)" }}>
                <td style={{ padding: "8px 6px" }}>{row.label}</td>
                <td style={{ padding: "8px 6px", fontWeight: 700 }}>{cell(row.signed)}</td>
                <td style={{ padding: "8px 6px", fontWeight: 700 }}>{cell(row.anon)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {areaRows.length > 0 ? (
        <>
          <h3 style={{ margin: "14px 0 8px", fontSize: 14 }}>Where the page views went</h3>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 14 }}>
              <tbody>
                {areaRows.map((row) => (
                  <tr key={row.label} style={{ borderBottom: "1px solid var(--color-border)" }}>
                    <td style={{ padding: "8px 6px" }}>{row.label}</td>
                    <td style={{ padding: "8px 6px", fontWeight: 700 }}>{cell(row.signed)}</td>
                    <td style={{ padding: "8px 6px", fontWeight: 700 }}>{cell(row.anon)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))",
          gap: 16,
          marginTop: 12,
        }}
      >
        <div>
          <div style={{ fontWeight: 600, fontSize: 13 }}>Signed-in pages</div>
          <PathList rows={report.signedIn.topPaths} empty="No page views in this window." />
        </div>
        <div>
          <div style={{ fontWeight: 600, fontSize: 13 }}>Signed-out pages</div>
          <PathList rows={report.anonymous.topPaths} empty="No signed-out page views in this window yet." />
          {report.anonymous.topArticles.length > 0 ? (
            <>
              <div style={{ fontWeight: 600, fontSize: 13, marginTop: 10 }}>Articles opened while signed out</div>
              <PathList rows={report.anonymous.topArticles} empty="" />
            </>
          ) : null}
        </div>
      </div>
      <p style={{ color: "var(--color-text-muted)", fontSize: 13, margin: "12px 0 0" }}>
        Set aside: {cell(asiaPeople)} {asiaPeople === 1 ? "person" : "people"} and {cell(asiaViews)} page views from
        Asia ({cell(report.asiaSignedInViews)} signed in, {cell(report.asiaAnonymousViews)} not).{" "}
        {cell(report.unknownCountryViews)} page views have no country, so they stay in the table above.{" "}
        {cell(report.crawlerHits)} crawler requests were skipped
        {report.crawlerTop.length > 0
          ? ` (${report.crawlerTop.map((row) => `${row.country} ${cell(row.hits)}`).join(", ")})`
          : ""}
        .
        {report.truncated ? " This window is larger than the comparison can read, so the oldest visits are missing." : ""}
      </p>
    </section>
  );
}
