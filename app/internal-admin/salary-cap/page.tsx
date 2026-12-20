import { requireSiteAdmin } from "@/lib/auth/siteAdmin";
import { getServiceRoleClient } from "@/lib/internalAdmin/serviceClient";
import {
  CURRENT_SALARY_CAP_BOOK,
  currentSalaryCapBookLabel,
  loadSiteAdminSalaryCapPage,
} from "@/lib/internalAdmin/siteAdminSalaryCap";
import { SalaryCapAdminView } from "./SalaryCapAdminView";
import styles from "../internal-admin.module.css";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Salary cap — Site admin",
};

function parseScope(raw: string | undefined): "not-in" | "all" {
  return raw === "all" ? "all" : "not-in";
}

export default async function InternalAdminSalaryCapPage({
  searchParams,
}: {
  searchParams: Promise<{ league?: string; scope?: string }>;
}) {
  const { user } = await requireSiteAdmin();
  const { league: leagueParam = "", scope: scopeParam } = await searchParams;
  const scope = parseScope(scopeParam);
  const leagueSlug = leagueParam.trim() || CURRENT_SALARY_CAP_BOOK;
  const admin = getServiceRoleClient();

  if (!admin) {
    return (
      <div>
        <h1 className={styles.pageTitle}>Salary cap</h1>
        <p style={{ color: "var(--color-text-muted)", maxWidth: 560 }}>
          Set <code>SUPABASE_SERVICE_ROLE_KEY</code> in the server environment to read locked league salary values.
        </p>
      </div>
    );
  }

  const data = await loadSiteAdminSalaryCapPage(admin, { userId: user.id, leagueSlug });
  const currentBookLabel = currentSalaryCapBookLabel();
  const selectedSlug = data.selectedLeague?.slug ?? CURRENT_SALARY_CAP_BOOK;

  return (
    <div>
      <h1 className={styles.pageTitle}>Salary cap</h1>
      <p className={styles.intro} style={{ maxWidth: 720 }}>
        Frozen wrestler values for salary cap leagues, including leagues you are not in. League prices lock at creation.
        The current book is what new leagues copy after the monthly refresh.
      </p>

      {data.error ? (
        <p
          role="alert"
          style={{
            color: "var(--color-red)",
            background: "var(--color-red-bg)",
            padding: "12px 14px",
            borderRadius: "var(--radius-sm)",
            marginBottom: 16,
          }}
        >
          {data.error}
        </p>
      ) : null}

      <SalaryCapAdminView
        leagues={data.leagues}
        selectedSlug={selectedSlug}
        scope={scope}
        viewingCurrentBook={data.viewingCurrentBook}
        bookLabel={data.bookLabel}
        currentBookLabel={currentBookLabel}
        selectedLeague={data.selectedLeague}
        rows={data.rows}
      />
    </div>
  );
}
