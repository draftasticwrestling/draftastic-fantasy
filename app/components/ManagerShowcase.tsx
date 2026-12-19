import Image from "next/image";
import Link from "next/link";
import { HistoryBackLink } from "@/app/components/HistoryBackButton";
import XpStatusStrip from "@/app/components/XpStatusStrip";
import type { ChampionDisplayRow } from "@/lib/leagueSeasonPlacements";
import { ORIGINAL_LEGACY_LEAGUE_SEASON_SLUG } from "@/lib/leagueStructure";
import type { EarnedAchievement, MyLeagueCard } from "@/lib/myLeaguesHome";

type LeagueCard = {
  heading: string;
  name: string;
  role: "commissioner" | "owner";
  teamName: string | null;
  visibility: "public" | "private";
  startDate: string | null;
  endDate: string | null;
  openHref: string;
  openLabel: string;
};

type Props = {
  backHref: string;
  backLabel: string;
  kicker: string;
  displayName: string;
  avatarUrl: string | null;
  levelLabel: string;
  totalXp: number;
  catchphrase?: string | null;
  league: LeagueCard;
  otherLeagues?: MyLeagueCard[];
  belts: ChampionDisplayRow[];
  achievements: EarnedAchievement[];
};

function formatYmd(value: string | null): string | null {
  if (!value) return null;
  const [year, month, day] = value.split("-").map(Number);
  if (!year || !month || !day) return value;
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatEarnedMonth(iso: string | null): string | null {
  if (!iso) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (!year || month < 1 || month > 12 || day < 1 || day > 31) return null;
    return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    });
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "America/Los_Angeles",
  });
}

function seasonRange(start: string | null, end: string | null): string | null {
  const a = formatYmd(start);
  const b = formatYmd(end);
  if (a && b) return `${a} – ${b}`;
  return a || b;
}

export default function ManagerShowcase({
  backHref,
  backLabel,
  kicker,
  displayName,
  avatarUrl,
  levelLabel,
  totalXp,
  catchphrase,
  league,
  otherLeagues = [],
  belts,
  achievements,
}: Props) {
  const initial = (displayName.trim().charAt(0) || "M").toUpperCase();
  const dates = seasonRange(league.startDate, league.endDate);
  const phrase = catchphrase?.trim() ?? "";

  return (
    <main className="my-leagues-page">
      <p className="my-leagues-back">
        <HistoryBackLink fallbackHref={backHref}>{backLabel}</HistoryBackLink>
      </p>

      <section className="my-leagues-hero" aria-label={displayName}>
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={avatarUrl} alt="" className="my-leagues-avatar" width={96} height={96} />
        ) : (
          <span className="my-leagues-avatar my-leagues-avatar--letter" aria-hidden>
            {initial}
          </span>
        )}
        <div>
          <p className="my-leagues-kicker">{kicker}</p>
          <h1>{displayName}</h1>
          <p className="my-leagues-level">{levelLabel}</p>
          {phrase ? <p className="my-leagues-meta">“{phrase}”</p> : null}
        </div>
      </section>

      <XpStatusStrip totalXp={totalXp} />

      <section className="my-leagues-card" aria-label={league.heading}>
        <h2>{league.heading}</h2>
        <p className="my-leagues-league-name">{league.name}</p>
        <p className="my-leagues-meta">
          {league.role === "commissioner" ? "GM" : "Owner"}
          {league.teamName ? ` · ${league.teamName}` : ""}
          {` · ${league.visibility === "public" ? "Public" : "Private"}`}
        </p>
        {dates ? <p className="my-leagues-meta">{dates}</p> : null}
        <Link href={league.openHref} className="my-leagues-open">
          {league.openLabel}
        </Link>
        {otherLeagues.length > 0 ? (
          <div className="my-leagues-others">
            <h3>Your other leagues</h3>
            <ul>
              {otherLeagues.map((item) => (
                <li key={item.id}>
                  <Link href={`/leagues/${item.slug}`} className="app-link">
                    {item.name}
                  </Link>
                  {item.role === "commissioner" ? <span>GM</span> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {otherLeagues.length > 0 ? (
          <p className="my-leagues-all">
            <Link href="/leagues" className="app-link">
              All leagues
            </Link>
          </p>
        ) : null}
      </section>

      <section className="my-leagues-card" aria-label="Championship belts">
        <h2>Belts</h2>
        {belts.length === 0 ? (
          <p className="my-leagues-empty">No championship belts yet.</p>
        ) : (
          <ul className="my-leagues-belts">
            {belts.map((belt) => (
              <li key={`${belt.leagueId}-${belt.seasonKey}`}>
                <Image
                  src={belt.beltSrc}
                  alt={belt.beltAlt}
                  width={560}
                  height={120}
                  sizes="(max-width: 640px) 100vw, 480px"
                  style={{ display: "block", width: "100%", height: "auto" }}
                />
                <p className="my-leagues-belt-title">{belt.leagueName}</p>
                <p className="my-leagues-meta">
                  {formatEarnedMonth(belt.earnedAt) ?? "Date unavailable"}
                  {belt.seasonSlug === ORIGINAL_LEGACY_LEAGUE_SEASON_SLUG
                    ? ""
                    : ` · ${belt.visibility === "public" ? "Public" : "Private"}`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="my-leagues-card" aria-label="Achievements">
        <h2>Achievements</h2>
        {achievements.length === 0 ? (
          <p className="my-leagues-empty">No achievements yet. Streaks, weekly highs, and league finishes show up here.</p>
        ) : (
          <ul className="my-leagues-achievements">
            {achievements.map((item) => (
              <li key={item.id}>
                <p className="my-leagues-achievement-title">
                  {item.title}
                  {item.count > 1 ? <span> ×{item.count}</span> : null}
                </p>
                <p className="my-leagues-meta">{item.detail}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
