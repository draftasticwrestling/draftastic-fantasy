import Link from "next/link";
import { ManagerAvatar } from "@/app/components/ManagerAvatar";
import "@/app/beat-the-founders/public.css";
import {
  formatFoundersPoints,
  formatFoundersRecord,
  pickFoundersWeek,
  type FoundersPublicBoard,
} from "@/lib/beatTheFoundersPublic";

export function HubBeatTheFoundersCard({ board }: { board: FoundersPublicBoard }) {
  const weekStart = pickFoundersWeek(
    board.weeks.map((week) => week.weekStart),
    null,
    board.currentWeekStart
  );
  const standings = board.standings.slice(0, 8);
  const matchupsHref = weekStart
    ? `/beat-the-founders?week=${encodeURIComponent(weekStart)}#matchups`
    : "/beat-the-founders#matchups";

  return (
    <article className="hub-founders-feed-card">
      <h3 className="hub-founders-feed-bar">
        <Link href="/beat-the-founders">Beat the Founders Contest</Link>
      </h3>
      <div className="hub-founders-feed-body">
        <p className="hub-founders-feed-deck">
          Public standings, this week&apos;s matchups, and every roster.
        </p>

        <ol className="hub-founders-feed-standings">
          {standings.map((row, index) => (
            <li key={row.userId}>
              <span className="hub-founders-feed-rank">{index + 1}</span>
              <ManagerAvatar
                avatarUrl={row.avatarUrl}
                fallbackLetter={row.name}
                size={28}
                radius={8}
                alt=""
              />
              <span className="hub-founders-feed-name">{row.name}</span>
              <span className="hub-founders-feed-record">{formatFoundersRecord(row)}</span>
              <span className="hub-founders-feed-points">{formatFoundersPoints(row.points)}</span>
            </li>
          ))}
        </ol>

        <p className="hub-founders-feed-links">
          <Link href="/beat-the-founders#standings">Standings</Link>
          <Link href={matchupsHref}>Matchups</Link>
          <Link href="/beat-the-founders#rosters">Rosters</Link>
        </p>
      </div>
    </article>
  );
}
