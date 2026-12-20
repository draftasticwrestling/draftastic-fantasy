export const CURRENT_SALARY_CAP_BOOK = "current";

export type SiteAdminSalaryCapLeague = {
  id: string;
  name: string;
  slug: string;
  created_at: string;
  league_type: string | null;
  visibility_type: string | null;
  public_status: string | null;
  start_date: string | null;
  end_date: string | null;
  isMember: boolean;
  bookLabel: string;
};

export type SiteAdminSalaryCapRow = {
  id: string;
  name: string;
  brand: string | null;
  roster: string;
  status: string | null;
  bookCost: number | null;
  currentCost: number | null;
};
