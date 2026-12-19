import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { aggregateWrestlerPoints } from "@/lib/scoring/aggregateWrestlerPoints.js";
import {
  computeHybridBeltHoldBySlugForCalendarYear,
  computeHybridPublicBeltHoldBySlug,
  getCurrentChampionsBySlug,
  inferReignsFromEvents,
  mergeReigns,
} from "@/lib/scoring/endOfMonthBeltPoints.js";
import { normalizeWrestlerName } from "@/lib/scoring/parsers/participantParser.js";
import { EVENT_STATUSES_FOR_SCORING } from "@/lib/eventsScoring";
import { brandByWrestlerSlugFromRows } from "@/lib/wrestlerBrandLookup";
import { isDraftableWrestler, isDraftableWrestlerForDraftTesting, normalizeWrestlerRowFromApi } from "@/lib/leagueDraft";
import { filterOutRetiredChampionshipTitles } from "@/lib/retiredChampionships.js";
import { TestDraft } from "./TestDraft";

export const metadata = {
  title: "Draft Testing — Admin — Draftastic Fantasy",
  description: "Temporary admin page for trying out draft features.",
};

export const dynamic = "force-dynamic";

export type WrestlerDraftRow = {
  id: string;
  name: string | null;
  gender: string | null;
  brand: string | null;
  dob: string | null;
  image_url: string | null;
  /** Status from API (e.g. Injured, INJ). Shown as injury badge on Draft Testing table. */
  status: string | null;
  /** Current championship(s) held, e.g. "WWE Championship". Shown under name. */
  currentChampionship: string | null;
};

export type PointsBySlug = Record<string, { rsPoints: number; plePoints: number; beltPoints: number }>;

export default async function DraftTestingPage() {
  const supabase = await createClient();

  const [
    wrestlersResult,
    { data: events2025 },
    { data: events2026 },
    { data: eventsAll },
    { data: rawReigns },
  ] = await Promise.all([
    supabase
      .from("wrestlers")
      .select('id, name, gender, brand, dob, image_url, "Status", "Classification"')
      .order("name", { ascending: true }),
    supabase
      .from("events")
      .select("id, name, date, matches")
      .in("status", [...EVENT_STATUSES_FOR_SCORING])
      .gte("date", "2025-01-01")
      .lte("date", "2025-12-31")
      .order("date", { ascending: true }),
    supabase
      .from("events")
      .select("id, name, date, matches")
      .in("status", [...EVENT_STATUSES_FOR_SCORING])
      .gte("date", "2026-01-01")
      .order("date", { ascending: true }),
    supabase
      .from("events")
      .select("id, name, date, matches")
      .in("status", [...EVENT_STATUSES_FOR_SCORING])
      .gte("date", "2025-01-01")
      .order("date", { ascending: true }),
    supabase
      .from("championship_history")
      .select("champion_slug, champion, title, title_name, won_date, start_date, lost_date, end_date")
      .order("won_date", { ascending: true }),
  ]);

  // If status column is missing, retry without status filter or with fewer columns.
  type WrestlerRow = Record<string, unknown>;
  let wrestlersRows: WrestlerRow[] | null = (wrestlersResult.data ?? null) as WrestlerRow[] | null;

  if (wrestlersResult.error && wrestlersRows == null) {
    const withoutStatus = await supabase
      .from("wrestlers")
      .select('id, name, gender, brand, dob, image_url, "Status", "Classification"')
      .order("name", { ascending: true });
    if (!withoutStatus.error && withoutStatus.data != null) {
      wrestlersRows = withoutStatus.data as WrestlerRow[];
    }
  }
  // If classification column is missing, try without it so the table still gets data
  if (wrestlersRows == null || wrestlersRows.length === 0) {
    const noClassification = await supabase
      .from("wrestlers")
      .select('id, name, gender, brand, dob, image_url, "Status"')
      .order("name", { ascending: true });
    if (!noClassification.error && noClassification.data != null && noClassification.data.length > 0) {
      wrestlersRows = noClassification.data as WrestlerRow[];
    }
  }
  // Last resort: minimal columns; include Status so injury badge can show
  if (wrestlersRows == null || wrestlersRows.length === 0) {
    const minimal = await supabase
      .from("wrestlers")
      .select('id, name, gender, brand, dob, image_url, "Status"')
      .order("name", { ascending: true });
    if (!minimal.error && minimal.data != null && minimal.data.length > 0) {
      wrestlersRows = minimal.data as WrestlerRow[];
    }
  }
  // Status is read from the canonical quoted "Status" column.

  const tableReigns = (rawReigns ?? []) as Array<{
    champion_slug?: string | null;
    champion_id?: string | null;
    champion?: string | null;
    champion_name?: string | null;
    title?: string | null;
    title_name?: string | null;
    won_date?: string | null;
    start_date?: string | null;
    lost_date?: string | null;
    end_date?: string | null;
  }>;
  const inferredReigns = inferReignsFromEvents(eventsAll ?? []);
  const reigns = mergeReigns(tableReigns, inferredReigns) as typeof tableReigns;
  const currentChampionsBySlug = getCurrentChampionsBySlug(reigns);
  const endOfMonthBeltPointsAll = computeHybridPublicBeltHoldBySlug(reigns);
  const endOfMonthBeltPoints2025 = computeHybridBeltHoldBySlugForCalendarYear(reigns, 2025);
  const endOfMonthBeltPoints2026 = computeHybridBeltHoldBySlugForCalendarYear(reigns, 2026);

  const normalizedRows = (wrestlersRows ?? []).map((r) => ({ ...r, ...normalizeWrestlerRowFromApi(r as Record<string, unknown>) }));
  // Use isDraftableWrestlerForDraftTesting so injured wrestlers appear in the table with injury badge
  let draftableRows = normalizedRows.filter((row) => isDraftableWrestlerForDraftTesting(row as Parameters<typeof isDraftableWrestlerForDraftTesting>[0]));
  if (draftableRows.length === 0 && normalizedRows.length > 0) {
    draftableRows = [...normalizedRows];
  }

  /** Read status from row (API may return Status or status). */
  function readStatus(row: Record<string, unknown>): string | null {
    const v = row.status ?? row.Status ?? (row as Record<string, unknown>).STATUS;
    return v != null && v !== "" ? String(v) : null;
  }

  const wrestlers: WrestlerDraftRow[] = draftableRows.map((w) => {
    const row = w as Record<string, unknown>;
    const statusVal = readStatus(row);
    const slugKey = String(row.id ?? "");
    const nameKey = row.name != null ? normalizeWrestlerName(String(row.name)) : "";
    const titles = filterOutRetiredChampionshipTitles(
      currentChampionsBySlug[slugKey] ?? (nameKey ? currentChampionsBySlug[nameKey] : null) ?? []
    );
    return {
      id: slugKey,
      name: row.name != null ? String(row.name) : null,
      gender: row.gender != null ? String(row.gender) : null,
      brand: row.brand != null ? String(row.brand) : null,
      dob: row.dob != null ? String(row.dob) : null,
      image_url: row.image_url != null && row.image_url !== "" ? String(row.image_url) : null,
      status: statusVal,
      currentChampionship: titles.length > 0 ? titles.join(", ") : null,
      // Send both casings so client always receives status (serialization may vary)
      ...(statusVal != null ? { Status: statusVal } : {}),
    };
  });

  const brandBySlugDraftTesting = brandByWrestlerSlugFromRows(
    draftableRows.map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id ?? ""),
        brand: r.brand != null && r.brand !== "" ? String(r.brand) : null,
      };
    })
  );
  const points2025Raw = aggregateWrestlerPoints(events2025 ?? [], brandBySlugDraftTesting) as PointsBySlug;
  const points2026Raw = aggregateWrestlerPoints(events2026 ?? [], brandBySlugDraftTesting) as PointsBySlug;
  const pointsAllRaw = aggregateWrestlerPoints(eventsAll ?? [], brandBySlugDraftTesting) as PointsBySlug;

  // Add monthly hold points to belt points so table shows combined (match + monthly) like profile
  function addMonthlyToPoints(
    points: PointsBySlug,
    monthlyBySlug: Record<string, number>
  ): PointsBySlug {
    const out = { ...points };
    for (const slug of Object.keys(out)) {
      const extra = monthlyBySlug[slug] ?? 0;
      out[slug] = { ...out[slug], beltPoints: out[slug].beltPoints + extra };
    }
    for (const slug of Object.keys(monthlyBySlug)) {
      if (!(slug in out)) {
        out[slug] = {
          rsPoints: 0,
          plePoints: 0,
          beltPoints: monthlyBySlug[slug] ?? 0,
        };
      }
    }
    return out;
  }
  const points2025 = addMonthlyToPoints(points2025Raw, endOfMonthBeltPoints2025);
  const points2026 = addMonthlyToPoints(points2026Raw, endOfMonthBeltPoints2026);
  const pointsAll = addMonthlyToPoints(pointsAllRaw, endOfMonthBeltPointsAll);

  const pointsByPeriod = {
    "2026": points2026,
    "2025": points2025,
    all: pointsAll,
  };

  return (
    <main
      className="app-page"
      style={{
        maxWidth: 1100,
        margin: "0 auto",
        padding: "2rem 1rem",
        fontSize: 16,
        lineHeight: 1.6,
      }}
    >
      <p style={{ marginBottom: 24 }}>
        <Link href="/internal-admin" className="app-link" style={{ fontWeight: 500 }}>
          ← Site admin
        </Link>
      </p>

      <h1 style={{ fontSize: "1.5rem", fontWeight: 700, marginBottom: 8 }}>
        Draft Testing
      </h1>
      <p style={{ color: "var(--color-text-muted)", marginBottom: 32 }}>
        Run test drafts: set the number of teams, then make every pick for every team (snake order). No real league or data is saved.
      </p>

      <TestDraft wrestlers={wrestlers} pointsByPeriod={pointsByPeriod} />
    </main>
  );
}
