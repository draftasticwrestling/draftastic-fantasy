"use client";

const TABLE_LEGEND_ITEMS: { abbr: string; full: string }[] = [
  { abbr: "Roster", full: "Brand/show (Raw, SmackDown, NXT, etc.)" },
  { abbr: "Rank", full: "Standing by total points in this view" },
  { abbr: "Titles", full: "Current championship(s)" },
  { abbr: "Faction", full: "Faction name (manager’s roster) or Free Agent (FA)" },
  { abbr: "Gender", full: "Male / Female" },
  { abbr: "Age", full: "Age in years" },
  { abbr: "R/S", full: "Points from Raw & SmackDown" },
  { abbr: "PLE", full: "Points from Premium Live Events" },
  { abbr: "Belt", full: "Title/championship points" },
  { abbr: "TOT", full: "Total fantasy points (R/S + PLE + Belt)" },
  { abbr: "PPM", full: "Points per match" },
  { abbr: "MW", full: "Matches wrestled" },
  { abbr: "Win", full: "Match wins" },
  { abbr: "W%", full: "Win percentage" },
  { abbr: "Loss", full: "Match losses" },
  { abbr: "L%", full: "Loss percentage" },
  { abbr: "NC", full: "No contest / draw" },
  { abbr: "DQW", full: "Wins via disqualification" },
  { abbr: "DQL", full: "Losses via disqualification" },
  { abbr: "DQ%", full: "Share of matches that ended in DQ" },
];

const CARD_LEGEND_ITEMS: { abbr: string; full: string }[] = [
  { abbr: "R/S", full: "Raw & SmackDown points" },
  { abbr: "PLE", full: "Premium Live Event points" },
  { abbr: "BELT", full: "Title/championship points" },
  { abbr: "PPM", full: "Points per match" },
  { abbr: "TOTAL POINTS", full: "R/S + PLE + Belt" },
];

const glossaryTitleStyle: React.CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  textTransform: "uppercase" as const,
  letterSpacing: "0.05em",
  marginBottom: 10,
  color: "var(--color-text, #1a1a1a)",
};

const glossaryGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
  gap: "4px 14px",
  margin: 0,
  padding: 0,
  listStyle: "none",
  fontSize: 11,
  color: "var(--color-text-muted, #555)",
  lineHeight: 1.6,
};

const glossaryItemStyle: React.CSSProperties = {
  display: "flex",
  gap: 6,
  alignItems: "baseline",
};

const glossarySectionStyle: React.CSSProperties = {
  marginTop: 16,
  padding: "10px 12px",
  background: "var(--color-bg-elevated, #f8f9fa)",
  borderRadius: 8,
  border: "1px solid var(--color-border, #e9ecef)",
};

type WrestlerTableLegendProps = {
  /** Road to SummerSlam: explain * on NXT-brand wrestler point columns. */
  rtsNxtPointsFootnote?: boolean;
  /** League Leaders column for share of teams that roster the wrestler. */
  showRosteredPercent?: boolean;
  /** Public stats tables omit league faction ownership. */
  hideFactionColumn?: boolean;
  /** Public mobile stats use D for draws / no contest. */
  publicMobileMatchLabels?: boolean;
};

/** Glossary at the bottom of the full wrestler data table (League Leaders, Free Agents, Wrestlers list). */
export function WrestlerTableLegend({
  rtsNxtPointsFootnote = false,
  showRosteredPercent = false,
  hideFactionColumn = false,
  publicMobileMatchLabels = false,
}: WrestlerTableLegendProps) {
  const legendItems = [
    ...TABLE_LEGEND_ITEMS.filter((item) => !(hideFactionColumn && item.abbr === "Faction")).map((item) =>
      publicMobileMatchLabels && item.abbr === "NC" ? { abbr: "D", full: "Draws / no contest" } : item
    ),
    ...(showRosteredPercent
      ? [
          {
            abbr: "% Ros.",
            full: "% Rostered — share of teams in active public and private leagues that currently have this wrestler",
          },
        ]
      : []),
  ];
  return (
    <section style={glossarySectionStyle} aria-label="Glossary">
      <h3 style={glossaryTitleStyle}>Glossary</h3>
      <ul style={glossaryGridStyle}>
        {legendItems.map(({ abbr, full }) => (
          <li key={abbr} style={glossaryItemStyle}>
            <strong style={{ color: "var(--color-text, #1a1a1a)", fontWeight: 600, whiteSpace: "nowrap" }}>{abbr}:</strong>
            <span>{full}</span>
          </li>
        ))}
      </ul>
      {rtsNxtPointsFootnote && (
        <p
          style={{
            marginTop: 12,
            marginBottom: 0,
            fontSize: 11,
            color: "var(--color-text-muted, #555)",
            lineHeight: 1.55,
          }}
        >
          <strong>Road to SummerSlam</strong> — (<strong>*</strong>) next to points means NXT event and belt points are included
          and some or all will not factor into league points.
        </p>
      )}
    </section>
  );
}

/** Glossary at the bottom of the roster card grid. */
export function WrestlerCardLegend() {
  return (
    <section style={glossarySectionStyle} aria-label="Glossary">
      <h3 style={glossaryTitleStyle}>Glossary</h3>
      <ul style={{ ...glossaryGridStyle, gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
        {CARD_LEGEND_ITEMS.map(({ abbr, full }) => (
          <li key={abbr} style={glossaryItemStyle}>
            <strong style={{ color: "var(--color-text, #1a1a1a)", fontWeight: 600 }}>{abbr}:</strong>
            <span>{full}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
