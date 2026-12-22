import Image from "next/image";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import { getChampionshipHistoryDataset } from "@/lib/championshipData";
import { supabase } from "@/lib/supabase";
import { getPwbsDisplayTitleForSlug } from "@/lib/pwbsChampionshipSlug.js";
import { displayChampionshipDate, reignLengthDays } from "@/lib/championshipTitleHistory";
import { getBeltImageUrlForTitle } from "@/lib/championshipBeltOverlay";
import {
  isChampionshipRetiredAsOf,
  getChampionshipRetirementYmd,
  getRetiredChampionshipEntry,
} from "@/lib/retiredChampionships.js";
import { buildCurrentChampionDisplay } from "@/lib/championshipCurrentReigns";
import { reignKindLabel } from "@/lib/championshipReignKind";
import styles from "../ChampionshipPages.module.css";

export const dynamic = "force-dynamic";

const BOXSORE_CHAMPIONSHIP_BASE = "https://prowrestlingboxscore.com/championship";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props) {
  const { slug } = await params;
  const data = await getChampionshipHistoryDataset();
  const bucket = data.titleHistoryBySlug.get(slug);
  const retiredEntry = getRetiredChampionshipEntry(slug);
  const title =
    bucket?.displayTitle ??
    getPwbsDisplayTitleForSlug(slug) ??
    retiredEntry?.displayNames?.[0] ??
    null;
  if (!title) {
    return { title: "Championship — Draftastic Fantasy" };
  }
  return {
    title: `${title} — Championship history — Draftastic Fantasy`,
    description: `Title history and current champion for the ${title}. Data from Pro Wrestling Boxscore.`,
    alternates: {
      canonical: `/championship/${encodeURIComponent(retiredEntry?.id && retiredEntry.id !== slug ? retiredEntry.id : slug)}`,
    },
  };
}

export default async function ChampionshipDetailPage({ params }: Props) {
  const { slug } = await params;
  const retiredAlias = getRetiredChampionshipEntry(slug);
  if (retiredAlias && retiredAlias.id !== slug) {
    permanentRedirect(`/championship/${encodeURIComponent(retiredAlias.id)}`);
  }

  const data = await getChampionshipHistoryDataset();
  const bucket = data.titleHistoryBySlug.get(slug);
  const knownTitle =
    bucket?.displayTitle ??
    getPwbsDisplayTitleForSlug(slug) ??
    retiredAlias?.displayNames?.[0] ??
    null;
  if (!knownTitle) notFound();

  const title = knownTitle;
  const retired = isChampionshipRetiredAsOf(slug) || isChampionshipRetiredAsOf(title);
  const retiredAtYmd = getChampionshipRetirementYmd(slug) ?? getChampionshipRetirementYmd(title);
  const items = [...(bucket?.items ?? [])]
    .map((h) => {
      if (h.lostDate != null && String(h.lostDate).trim() !== "") return h;
      if (!retiredAtYmd) return h;
      if (h.wonDate >= retiredAtYmd) return h;
      return { ...h, lostDate: retiredAtYmd };
    })
    .sort((a, b) => b.wonDate.localeCompare(a.wonDate));

  const openItems = items.filter((h) => h.lostDate == null || String(h.lostDate).trim() === "");
  const display = retired
    ? {
        primary: [] as ReturnType<typeof buildCurrentChampionDisplay>["primary"],
        secondary: [] as ReturnType<typeof buildCurrentChampionDisplay>["secondary"],
        primaryLabel: "Retired",
        secondaryLabel: null as string | null,
        tagTeamName: null as string | null,
        hasTeamNameRow: false,
        hasInterim: false,
        primaryMetaItem: null as ReturnType<typeof buildCurrentChampionDisplay>["primaryMetaItem"],
      }
    : buildCurrentChampionDisplay(title, openItems, {
        wrestlerBySlug: data.wrestlerBySlug,
        wrestlerByNameKey: data.wrestlerByNameKey,
        tagTeamMonikerByMemberKey: data.tagTeamMonikerByMemberKey,
      });
  const currentChamps = display.primary;
  const inactiveChamps = display.secondary;
  const { tagTeamName, hasTeamNameRow } = display;

  const beltImageUrl = getBeltImageUrlForTitle(title);
  const boxscoreUrl = `${BOXSORE_CHAMPIONSHIP_BASE}/${encodeURIComponent(slug)}`;

  const metaItem = display.primaryMetaItem ?? (retired ? null : openItems[0] ?? null);
  const retiredLabel = retiredAtYmd
    ? `Title retired ${displayChampionshipDate(retiredAtYmd)} — history below is preserved.`
    : "Title retired — history below is preserved.";
  let vacationReason: string | null = null;
  if (!retired && openItems.length === 0) {
    const { data: champRow } = await supabase
      .from("championships")
      .select("vacation_reason")
      .eq("id", slug)
      .maybeSingle();
    const rawReason = (champRow as { vacation_reason?: string | null } | null)?.vacation_reason;
    vacationReason = rawReason != null && String(rawReason).trim() !== "" ? String(rawReason).trim() : null;
  }
  const wonSubtitle = retired
    ? retiredLabel
    : metaItem == null
      ? vacationReason
        ? `Vacated: ${vacationReason}`
        : "No current champion"
      : metaItem.eventWon != null && String(metaItem.eventWon).trim() !== ""
        ? `Won ${displayChampionshipDate(metaItem.wonDate)} at ${metaItem.eventWon}`
        : `Won ${displayChampionshipDate(metaItem.wonDate)}`;

  const rowsNewestFirst = items.map((h) => ({
    ...h,
    days: reignLengthDays(h.wonDate, h.lostDate),
  }));

  return (
    <div className={styles.page}>
      <nav className={styles.breadcrumb} aria-label="Breadcrumb">
        <Link href="/">Home</Link>
        {" · "}
        <Link href="/wrestlers">Wrestlers</Link>
        {" · "}
        <Link href="/championship">Championships</Link>
      </nav>

      <article className={styles.hero}>
        <h1 className={styles.title}>{title}</h1>
        {beltImageUrl && (
          <Image
            src={beltImageUrl}
            alt=""
            width={280}
            height={72}
            sizes="(max-width: 640px) 90vw, 280px"
            className={styles.belt}
          />
        )}
        <div className={styles.currentBlock}>
          <p className={styles.currentLabel}>{display.primaryLabel}</p>
          {retired || currentChamps.length === 0 ? (
            <>
              <p className={styles.championNames}>{retired ? "—" : "Vacant"}</p>
              <p className={styles.currentWonMeta}>{wonSubtitle}</p>
            </>
          ) : (
            <>
          <div className={styles.avatarRow}>
            {currentChamps.map((c) => (
              <div key={`${c.championSlug}-${c.champion}`}>
                {c.imageUrl ? (
                  <Image
                    src={c.imageUrl}
                    alt=""
                    width={56}
                    height={56}
                    sizes="56px"
                    className={styles.avatar}
                  />
                ) : (
                  <div className={styles.avatarPlaceholder} aria-hidden>
                    ?
                  </div>
                )}
              </div>
            ))}
          </div>
          {hasTeamNameRow ? (
            <p
              className={
                tagTeamName
                  ? styles.championTeamName
                  : `${styles.championTeamName} ${styles.championTeamNameEmpty}`
              }
            >
              {tagTeamName ?? "\u00a0"}
            </p>
          ) : null}
          <p className={styles.championNames}>{currentChamps.map((c) => c.champion).join(" & ")}</p>
          <p className={styles.currentWonMeta}>{wonSubtitle}</p>

          {display.hasInterim && inactiveChamps.length > 0 ? (
            <div className={styles.inactiveBlock}>
              <p className={`${styles.currentLabel} ${styles.inactiveLabel}`}>
                {display.secondaryLabel ?? "Champion (inactive)"}
              </p>
              <div className={`${styles.avatarRow} ${styles.avatarRowSm}`}>
                {inactiveChamps.map((c) => (
                  <div key={`inactive-${c.championSlug}-${c.champion}`}>
                    {c.imageUrl ? (
                      <Image
                        src={c.imageUrl}
                        alt=""
                        width={40}
                        height={40}
                        sizes="40px"
                        className={`${styles.avatar} ${styles.avatarSm}`}
                      />
                    ) : (
                      <div className={`${styles.avatarPlaceholder} ${styles.avatarPlaceholderSm}`} aria-hidden>
                        ?
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <p className={styles.inactiveNames}>{inactiveChamps.map((c) => c.champion).join(" & ")}</p>
            </div>
          ) : null}
            </>
          )}
        </div>
      </article>

      <h2 className={styles.sectionTitle}>Title history</h2>
      <p className={styles.sectionCaption}>
        {rowsNewestFirst.length === 0
          ? retired
            ? "This title is retired. No reigns are on file."
            : "No reigns are on file."
          : "Most recent champion at top; chronological order by date won."}
      </p>
      <div className={styles.tableWrap}>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Champion</th>
              <th scope="col">Defeated</th>
              <th scope="col">Date won</th>
              <th scope="col">Event won</th>
              <th scope="col">Date lost</th>
              <th scope="col">Event lost</th>
              <th scope="col">Days</th>
            </tr>
          </thead>
          <tbody>
            {rowsNewestFirst.length === 0 ? (
              <tr>
                <td colSpan={7} className={styles.muted}>
                  —
                </td>
              </tr>
            ) : null}
            {rowsNewestFirst.map((h) => {
              const profileSlug = data.wrestlerBySlug.has(h.championSlug) ? h.championSlug : null;
              const defeatedSlug =
                h.defeatedSlug && data.wrestlerBySlug.has(h.defeatedSlug) ? h.defeatedSlug : null;
              const daysDisplay =
                h.lostDate == null
                  ? "—"
                  : h.daysHeldDb != null
                    ? String(h.daysHeldDb)
                    : h.days != null
                      ? String(h.days)
                      : "—";
              const kindBadge = reignKindLabel(h.reignKind);
              return (
                <tr key={`${h.championSlug}-${h.wonDate}-${h.lostDate ?? "present"}-${h.reignKind ?? ""}`}>
                  <td>
                    <div className={styles.cellChampion}>
                      {h.imageUrl ? (
                        <Image
                          src={h.imageUrl}
                          alt=""
                          width={36}
                          height={36}
                          sizes="36px"
                          className={styles.cellThumb}
                        />
                      ) : (
                        <span className={styles.thumbPh} aria-hidden>
                          ?
                        </span>
                      )}
                      <span>
                        {profileSlug ? (
                          <Link
                            href={`/wrestlers/${encodeURIComponent(profileSlug)}`}
                            style={{ color: "#e8e8e8", fontWeight: 600, textDecoration: "none" }}
                          >
                            {h.champion}
                          </Link>
                        ) : (
                          <span style={{ fontWeight: 600 }}>{h.champion}</span>
                        )}
                        {kindBadge && h.lostDate == null ? (
                          <span className={styles.reignKindBadge} data-kind={h.reignKind ?? ""}>
                            {kindBadge}
                          </span>
                        ) : null}
                      </span>
                    </div>
                  </td>
                  <td>
                    {h.defeated ? (
                      defeatedSlug ? (
                        <Link
                          href={`/wrestlers/${encodeURIComponent(defeatedSlug)}`}
                          className={styles.cellLink}
                        >
                          {h.defeated}
                        </Link>
                      ) : (
                        <span>{h.defeated}</span>
                      )
                    ) : (
                      <span className={styles.muted}>—</span>
                    )}
                  </td>
                  <td>{displayChampionshipDate(h.wonDate)}</td>
                  <td>{h.eventWon ? h.eventWon : <span className={styles.muted}>—</span>}</td>
                  <td>{h.lostDate ? displayChampionshipDate(h.lostDate) : "—"}</td>
                  <td>
                    {h.eventLost ? h.eventLost : <span className={styles.muted}>—</span>}
                  </td>
                  <td className={styles.muted}>{daysDisplay}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className={styles.external}>
        Same title on Pro Wrestling Boxscore:{" "}
        <a href={boxscoreUrl} target="_blank" rel="noopener noreferrer">
          {slug}
        </a>
      </p>
    </div>
  );
}
