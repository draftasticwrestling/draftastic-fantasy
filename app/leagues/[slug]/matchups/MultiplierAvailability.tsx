import {
  MULTIPLIER_SEASON_CAP,
  multiplierAvailability,
  type WrestlerSeasonUses,
} from "@/lib/multiplierLeagueRules";

function UseMarks({ left }: { left: number }) {
  return (
    <span className="multiplier-availability__marks" aria-hidden>
      {Array.from({ length: MULTIPLIER_SEASON_CAP }, (_, index) =>
        index < left ? (
          <span key={index} className="multiplier-availability__check">
            ✓
          </span>
        ) : (
          <span key={index} className="multiplier-availability__x">
            ✕
          </span>
        )
      )}
    </span>
  );
}

export function MultiplierAvailability({
  uses,
  tone = "default",
}: {
  uses?: WrestlerSeasonUses | null;
  tone?: "default" | "onDark";
}) {
  const { multipliersLeft, blocksLeft } = multiplierAvailability(uses ?? undefined);
  const title = `${multipliersLeft} multiplier${multipliersLeft === 1 ? "" : "s"} available, ${blocksLeft} block${blocksLeft === 1 ? "" : "s"} available`;
  return (
    <span
      className={tone === "onDark" ? "multiplier-availability multiplier-availability--on-dark" : "multiplier-availability"}
      title={title}
      aria-label={title}
    >
      <span>
        2x <UseMarks left={multipliersLeft} />
      </span>
      <span aria-hidden>·</span>
      <span>
        Blk <UseMarks left={blocksLeft} />
      </span>
    </span>
  );
}
