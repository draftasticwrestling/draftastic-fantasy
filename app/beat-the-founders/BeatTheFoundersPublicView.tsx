import Link from "next/link";
import { ManagerAvatar } from "@/app/components/ManagerAvatar";
import {
  formatFoundersPoints,
  formatFoundersRecord,
  type FoundersPublicBoard,
  type FoundersPublicMatchup,
  type FoundersPublicWeek,
} from "@/lib/beatTheFoundersPublic";

function matchupLeaderId(matchup: FoundersPublicMatchup, finalized: boolean): string | null {
  if (!finalized || matchup.sides.length < 2) return null;
  const top = Math.max(...matchup.sides.map((side) => side.points));
  const leaders = matchup.sides.filter((side) => side.points === top);
  return leaders.length === 1 ? leaders[0].userId : null;
}

function weekHref(weekStart: string): string {
  return `/beat-the-founders?week=${encodeURIComponent(weekStart)}#matchups`;
}

export function BeatTheFoundersPublicView({
  board,
  week,
}: {
  board: FoundersPublicBoard;
  week: FoundersPublicWeek | null;
}) {
  const weekIndex = week ? board.weeks.findIndex((item) => item.weekStart === week.weekStart) : -1;
  const previousWeek = weekIndex > 0 ? board.weeks[weekIndex - 1] : null;
  const nextWeek =
    weekIndex >= 0 && weekIndex < board.weeks.length - 1 ? board.weeks[weekIndex + 1] : null;

  return (
    <main className="app-page btf-public">
      <p className="btf-public-back">
        <Link href="/" className="app-link">
          ← Home
        </Link>
      </p>
      <header className="btf-public-hero">
        <p className="btf-public-kicker">Public league</p>
        <h1>{board.leagueName}</h1>
        <p>
          Standings, weekly matchups, and rosters for the Beat the Founders contest.{" "}
          <Link href="/beat-the-founders/rules" className="app-link">
            Contest rules
          </Link>
        </p>
        <nav className="btf-public-jump" aria-label="Beat the Founders sections">
          <a href="#standings">Standings</a>
          <a href="#matchups">Matchups</a>
          <a href="#rosters">Rosters</a>
        </nav>
      </header>

      <section id="standings" className="btf-public-section">
        <h2>Standings</h2>
        <ol className="btf-standings">
          {board.standings.map((row, index) => (
            <li key={row.userId}>
              <span className="btf-rank">{index + 1}</span>
              <ManagerAvatar
                avatarUrl={row.avatarUrl}
                fallbackLetter={row.name}
                size={40}
                radius={10}
                alt=""
              />
              <div className="btf-standing-name">
                <a href={`#roster-${row.userId}`}>{row.name}</a>
                {row.isFounder ? <span>Founder</span> : null}
              </div>
              <span className="btf-record">{formatFoundersRecord(row)}</span>
              <span className="btf-points">{formatFoundersPoints(row.points)}</span>
            </li>
          ))}
        </ol>
      </section>

      <section id="matchups" className="btf-public-section">
        <div className="btf-section-head">
          <h2>Weekly matchups</h2>
          {week ? <p>{week.label}</p> : null}
        </div>
        <div className="btf-week-nav">
          {previousWeek ? (
            <Link href={weekHref(previousWeek.weekStart)} className="app-link">
              ← Previous week
            </Link>
          ) : (
            <span />
          )}
          {nextWeek ? (
            <Link href={weekHref(nextWeek.weekStart)} className="app-link">
              Next week →
            </Link>
          ) : null}
        </div>
        {week && week.matchups.length > 0 ? (
          <ul className="btf-matchups">
            {week.matchups.map((matchup) => {
              const leaderId = matchupLeaderId(matchup, week.finalized);
              return (
                <li key={matchup.sides.map((side) => side.userId).join("-")}>
                  {matchup.sides.map((side) => (
                    <a key={side.userId} href={`#roster-${side.userId}`} className="btf-matchup-side">
                      <ManagerAvatar
                        avatarUrl={side.avatarUrl}
                        fallbackLetter={side.name}
                        size={36}
                        radius={8}
                        alt=""
                      />
                      <span className="btf-matchup-name">{side.name}</span>
                      <span className="btf-matchup-score">
                        <strong>{formatFoundersPoints(side.points)}</strong>
                        {side.userId === leaderId ? <em>Win</em> : null}
                      </span>
                    </a>
                  ))}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="btf-empty">No matchups are scheduled for this week.</p>
        )}
      </section>

      <section id="rosters" className="btf-public-section">
        <h2>Rosters</h2>
        <nav className="btf-roster-jump" aria-label="Owners">
          {board.rosters.map((roster) => (
            <a key={roster.userId} href={`#roster-${roster.userId}`}>
              {roster.name}
            </a>
          ))}
        </nav>
        <div className="btf-rosters">
          {board.rosters.map((roster) => (
            <article key={roster.userId} id={`roster-${roster.userId}`} className="btf-roster">
              <header>
                <ManagerAvatar
                  avatarUrl={roster.avatarUrl}
                  fallbackLetter={roster.name}
                  size={44}
                  radius={10}
                  alt=""
                />
                <div>
                  <h3>{roster.name}</h3>
                  {roster.isFounder || roster.wrestlers.length > 0 ? (
                    <p>
                      {roster.isFounder ? "Founder" : ""}
                      {roster.isFounder && roster.wrestlers.length > 0 ? " · " : ""}
                      {roster.wrestlers.length > 0 ? `${roster.wrestlers.length} wrestlers` : ""}
                    </p>
                  ) : null}
                  {roster.catchphrase ? <p className="btf-catchphrase">{roster.catchphrase}</p> : null}
                </div>
              </header>
              {roster.wrestlers.length > 0 ? (
                <ul>
                  {roster.wrestlers.map((wrestler) => (
                    <li key={wrestler.id}>
                      {wrestler.imageUrl ? (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img src={wrestler.imageUrl} alt="" width={36} height={36} />
                      ) : (
                        <span className="btf-wrestler-ph" aria-hidden="true" />
                      )}
                      <Link href={`/wrestlers/${encodeURIComponent(wrestler.id)}`}>{wrestler.name}</Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="btf-empty">No active wrestlers.</p>
              )}
            </article>
          ))}
        </div>
      </section>
    </main>
  );
}
