import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { SALARY_CAP_COST_TIERS, leagueUsesSalaryCap } from "@/lib/leagueStructure";
import { getLeagueFrozenSalaryCosts } from "@/lib/salaryCapSeedPricing";
import { SALARY_CAP_MONTHLY_PRICING_START } from "@/lib/salaryCapMonthlyPricing";
import { isHiddenCanonicalListSlug } from "@/lib/scoring/personaResolution.js";
import { wrestlerRosterFromBrand } from "@/lib/wrestlerRosterFromBrand";
import { getCivilYmdInPst } from "@/lib/pstCivilTime";
import {
  CURRENT_SALARY_CAP_BOOK,
  type SiteAdminSalaryCapLeague,
  type SiteAdminSalaryCapRow,
} from "@/lib/internalAdmin/siteAdminSalaryCapShared";

export { CURRENT_SALARY_CAP_BOOK };
export type { SiteAdminSalaryCapLeague, SiteAdminSalaryCapRow };

const VALID_COSTS = new Set<number>(SALARY_CAP_COST_TIERS);

export type SiteAdminSalaryCapPageData = {
  leagues: SiteAdminSalaryCapLeague[];
  selectedLeague: SiteAdminSalaryCapLeague | null;
  viewingCurrentBook: boolean;
  bookLabel: string;
  rows: SiteAdminSalaryCapRow[];
  error?: string;
};

function monthYearLabel(ymd: string): string {
  const date = new Date(`${ymd.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return ymd.slice(0, 10);
  return date.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Which locked price book a salary-cap league copied at creation. */
export function salaryCapBookLabelForCreatedAt(createdAt: string): string {
  const ymd = String(createdAt ?? "").slice(0, 10);
  if (!ymd) return "Unknown book";
  if (ymd >= SALARY_CAP_MONTHLY_PRICING_START) {
    return `${monthYearLabel(ymd)} book`;
  }
  if (ymd >= "2026-08-02") return "August 2026 seed";
  if (ymd >= "2026-07-07") return "July 2026 seed";
  if (ymd >= "2026-06-17") return "June 2026 seed";
  return "May 2026 seed";
}

export function currentSalaryCapBookLabel(asOf: Date = new Date()): string {
  return `${monthYearLabel(getCivilYmdInPst(asOf.getTime()))} book`;
}

function costFromDb(value: unknown): number | null {
  return typeof value === "number" && VALID_COSTS.has(value) ? value : null;
}

async function memberLeagueIds(admin: SupabaseClient, userId: string): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin
      .from("league_members")
      .select("league_id")
      .eq("user_id", userId)
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    const page = (data ?? []) as Array<{ league_id?: string }>;
    for (const row of page) {
      const id = String(row.league_id ?? "").trim();
      if (id) ids.add(id);
    }
    if (page.length < 1000) break;
  }
  return ids;
}

export async function loadSiteAdminSalaryCapPage(
  admin: SupabaseClient,
  params: { userId: string; leagueSlug: string }
): Promise<SiteAdminSalaryCapPageData> {
  const viewingCurrentBook = !params.leagueSlug || params.leagueSlug === CURRENT_SALARY_CAP_BOOK;
  const currentBookLabel = currentSalaryCapBookLabel();

  const { data: leagueRows, error: leagueError } = await admin
    .from("leagues")
    .select("id, name, slug, created_at, league_type, visibility_type, public_status, start_date, end_date")
    .in("league_type", ["salary_cap", "salary_cap_h2h"])
    .order("created_at", { ascending: false });
  if (leagueError) {
    return {
      leagues: [],
      selectedLeague: null,
      viewingCurrentBook: true,
      bookLabel: currentBookLabel,
      rows: [],
      error: leagueError.message,
    };
  }

  let memberships: Set<string>;
  try {
    memberships = await memberLeagueIds(admin, params.userId);
  } catch (err) {
    return {
      leagues: [],
      selectedLeague: null,
      viewingCurrentBook: true,
      bookLabel: currentBookLabel,
      rows: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const leagues: SiteAdminSalaryCapLeague[] = ((leagueRows ?? []) as Array<Record<string, unknown>>)
    .filter((row) => leagueUsesSalaryCap(String(row.league_type ?? "")))
    .map((row) => {
      const id = String(row.id ?? "");
      const createdAt = String(row.created_at ?? "");
      return {
        id,
        name: String(row.name ?? row.slug ?? "League"),
        slug: String(row.slug ?? ""),
        created_at: createdAt,
        league_type: (row.league_type as string | null) ?? null,
        visibility_type: (row.visibility_type as string | null) ?? null,
        public_status: (row.public_status as string | null) ?? null,
        start_date: (row.start_date as string | null) ?? null,
        end_date: (row.end_date as string | null) ?? null,
        isMember: memberships.has(id),
        bookLabel: salaryCapBookLabelForCreatedAt(createdAt),
      };
    });

  const selectedLeague = viewingCurrentBook
    ? null
    : (leagues.find((league) => league.slug === params.leagueSlug) ?? null);

  if (!viewingCurrentBook && !selectedLeague) {
    return {
      leagues,
      selectedLeague: null,
      viewingCurrentBook: true,
      bookLabel: currentBookLabel,
      rows: [],
      error: "That salary cap league was not found.",
    };
  }

  const { data: wrestlerRows, error: wrestlerError } = await admin
    .from("wrestlers")
    .select('id, name, brand, "Status", salary_cap_cost')
    .order("name", { ascending: true });
  if (wrestlerError) {
    return {
      leagues,
      selectedLeague,
      viewingCurrentBook,
      bookLabel: selectedLeague?.bookLabel ?? currentBookLabel,
      rows: [],
      error: wrestlerError.message,
    };
  }

  const frozenCosts = selectedLeague ? await getLeagueFrozenSalaryCosts(admin, selectedLeague.id) : {};

  const rows: SiteAdminSalaryCapRow[] = [];
  for (const raw of (wrestlerRows ?? []) as Array<Record<string, unknown>>) {
    const id = String(raw.id ?? "").trim();
    if (!id || isHiddenCanonicalListSlug(id)) continue;
    const currentCost = costFromDb(raw.salary_cap_cost);
    const bookCost = selectedLeague ? costFromDb(frozenCosts[id]) : currentCost;
    if (bookCost == null && currentCost == null) continue;
    rows.push({
      id,
      name: String(raw.name ?? id),
      brand: (raw.brand as string | null) ?? null,
      roster: wrestlerRosterFromBrand((raw.brand as string | null) ?? null),
      status: raw.Status != null ? String(raw.Status) : null,
      bookCost,
      currentCost,
    });
  }

  return {
    leagues,
    selectedLeague,
    viewingCurrentBook: selectedLeague == null,
    bookLabel: selectedLeague?.bookLabel ?? currentBookLabel,
    rows,
  };
}
