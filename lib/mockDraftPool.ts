import "server-only";

import { unstable_cache } from "next/cache";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { EVENT_STATUSES_FOR_SCORING } from "@/lib/eventsScoring";
import { isLiveDraftBoardWrestler, normalizeWrestlerRowFromApi } from "@/lib/leagueDraft";
import { ROAD_TO_WAR_GAMES_2026 } from "@/lib/leagueSeasons";
import { addDaysYmd } from "@/lib/salaryCapMonthlyPricing";
import { getCivilYmdInPst } from "@/lib/pstCivilTime";
import { aggregateWrestlerPoints } from "@/lib/scoring/aggregateWrestlerPoints.js";
import { brandByWrestlerSlugFromRows } from "@/lib/wrestlerBrandLookup";
import { genderFilterKey } from "@/lib/wrestlerGenderFilter";
import type { MockBrand, MockDraftWrestler, MockGender, MockPointsPeriod } from "@/lib/mockDraftEngine";

/**
 * One cached roster payload for the practice draft.
 * Point periods match the live draft room: all-time, last 90 days, last season,
 * 2026, and 2025, scored from the same event windows. The room never calls back —
 * picks stay in the browser.
 */
const MOCK_POOL_REVALIDATE_SECONDS = 1800;

function publicClient(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";
  if (!url || !anon) return null;
  return createClient(url, anon);
}

function mockBrand(brand: string | null | undefined): MockBrand {
  const lower = (brand ?? "").trim().toLowerCase();
  if (lower === "raw") return "Raw";
  if (lower === "smackdown" || lower === "smack down") return "SmackDown";
  if (lower === "nxt" || lower.includes("nxt")) return "NXT";
  return "Other";
}

function isInjured(status: string | null | undefined): boolean {
  if (!status) return false;
  const s = status.trim().toLowerCase();
  return s === "injured" || s === "inj" || s.includes("injured");
}

type WrestlerSource = {
  id: string;
  name: string;
  gender: string | null;
  brand: string | null;
  imageUrl: string | null;
  status: string | null;
  rating: number;
};

type PointBuckets = Record<MockPointsPeriod, number>;

function emptyBuckets(): PointBuckets {
  return { allTime: 0, ninetyDay: 0, lastSeason: 0, y2026: 0, y2025: 0 };
}

function readRating(row: Record<string, unknown>): number {
  const raw = row["2K26 rating"] ?? row["2K25 rating"];
  const rating = Number(raw ?? 0);
  return Number.isFinite(rating) ? rating : 0;
}

async function loadWrestlerRows(supabase: SupabaseClient): Promise<WrestlerSource[]> {
  const full = await supabase
    .from("wrestlers")
    .select('id, name, gender, brand, image_url, "Status", "Classification", "2K26 rating", "2K25 rating"')
    .order("name", { ascending: true });

  const data = !full.error ? full.data : null;
  const rows =
    data ??
    (
      await supabase
        .from("wrestlers")
        .select('id, name, gender, brand, image_url, "Status"')
        .order("name", { ascending: true })
    ).data ??
    [];

  return rows.flatMap((row) => {
    const record = row as Record<string, unknown>;
    const normalized = normalizeWrestlerRowFromApi(record);
    const id = normalized.id ?? (record.id != null ? String(record.id) : "");
    const name = record.name != null ? String(record.name).trim() : "";
    if (!id || !name) return [];
    const brand = normalized.brand ?? (record.brand != null ? String(record.brand) : null);
    if (
      !isLiveDraftBoardWrestler(
        {
          id,
          status: normalized.status,
          classification: normalized.classification,
          brand,
        },
        { includeNxt: true }
      )
    ) {
      return [];
    }
    return [
      {
        id,
        name,
        gender: record.gender != null ? String(record.gender) : null,
        brand,
        imageUrl: record.image_url != null && record.image_url !== "" ? String(record.image_url) : null,
        status: normalized.status ?? null,
        rating: readRating(record),
      },
    ];
  });
}

function pointTotal(row: { rsPoints?: number; plePoints?: number; beltPoints?: number } | undefined): number {
  return (row?.rsPoints ?? 0) + (row?.plePoints ?? 0) + (row?.beltPoints ?? 0);
}

type ScoredEvent = { id: string; name: string; date: string; matches?: object[] };

async function pointsByWrestlerId(
  supabase: SupabaseClient,
  wrestlers: WrestlerSource[]
): Promise<Map<string, PointBuckets>> {
  const buckets = new Map<string, PointBuckets>();
  const bucketFor = (id: string) => {
    let row = buckets.get(id);
    if (!row) {
      row = emptyBuckets();
      buckets.set(id, row);
    }
    return row;
  };

  const todayYmd = getCivilYmdInPst(Date.now());
  const ninetyFrom = addDaysYmd(todayYmd, -90);
  const [eventsAll, events2025, events2026] = await Promise.all([
    supabase
      .from("events")
      .select("id, name, date, matches")
      .in("status", [...EVENT_STATUSES_FOR_SCORING])
      .gte("date", "2020-01-01")
      .order("date", { ascending: true })
      .limit(10000),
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
  ]);

  const brandBySlug = brandByWrestlerSlugFromRows(wrestlers.map((w) => ({ id: w.id, brand: w.brand })));
  const cast = (data: unknown): ScoredEvent[] => (Array.isArray(data) ? (data as ScoredEvent[]) : []);
  const yearEvents = [...cast(events2025.data), ...cast(events2026.data)];
  const inWindow = (fromYmd: string, toYmd: string) =>
    yearEvents.filter((event) => {
      const ymd = String(event.date).slice(0, 10);
      return ymd >= fromYmd && ymd <= toYmd;
    });
  const applyWindow = (period: MockPointsPeriod, events: ScoredEvent[]) => {
    const aggregated = aggregateWrestlerPoints(events, brandBySlug) as Record<
      string,
      { rsPoints: number; plePoints: number; beltPoints: number }
    >;
    for (const [id, row] of Object.entries(aggregated)) {
      bucketFor(id)[period] = pointTotal(row);
    }
  };
  if (!eventsAll.error) applyWindow("allTime", cast(eventsAll.data));
  if (!events2026.error) applyWindow("y2026", cast(events2026.data));
  if (!events2025.error) applyWindow("y2025", cast(events2025.data));
  if (!events2025.error && !events2026.error) {
    applyWindow("ninetyDay", inWindow(ninetyFrom, todayYmd));
    applyWindow(
      "lastSeason",
      inWindow(ROAD_TO_WAR_GAMES_2026.season_start_ymd, ROAD_TO_WAR_GAMES_2026.season_end_ymd)
    );
  }
  return buckets;
}

async function loadMockDraftPool(): Promise<MockDraftWrestler[]> {
  const supabase = publicClient();
  if (!supabase) return [];

  const wrestlers = await loadWrestlerRows(supabase);
  const points = await pointsByWrestlerId(supabase, wrestlers);
  const ranked: MockDraftWrestler[] = wrestlers
    .map((w) => {
      const pointsByPeriod = points.get(w.id) ?? emptyBuckets();
      return {
        id: w.id,
        name: w.name,
        gender: genderFilterKey(w) as MockGender,
        brand: mockBrand(w.brand),
        imageUrl: w.imageUrl,
        injured: isInjured(w.status),
        points: pointsByPeriod.allTime,
        pointsByPeriod,
        rating: w.rating,
        rank: 0,
      };
    })
    .sort((a, b) => b.points - a.points || b.rating - a.rating || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  ranked.forEach((w, i) => {
    w.rank = i + 1;
  });
  return ranked;
}

export const getMockDraftPool = unstable_cache(loadMockDraftPool, ["mock-draft-pool-v2"], {
  revalidate: MOCK_POOL_REVALIDATE_SECONDS,
});
