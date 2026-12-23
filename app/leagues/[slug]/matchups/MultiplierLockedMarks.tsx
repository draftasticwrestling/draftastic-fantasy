export type MultiplierLockedMark = {
  multiplied: boolean;
  blocked: boolean;
};

export function MultiplierLockedMarks({
  marks,
  tone = "default",
}: {
  marks?: MultiplierLockedMark | null;
  tone?: "default" | "onDark";
}) {
  if (!marks?.multiplied && !marks?.blocked) return null;
  const toneClass = tone === "onDark" ? " multiplier-locked-marks--on-dark" : "";
  return (
    <span className={`multiplier-locked-marks${toneClass}`}>
      {marks.multiplied ? (
        <span className="multiplier-locked-mark multiplier-locked-mark--2x" title="Multiplied this week">
          2x
        </span>
      ) : null}
      {marks.blocked ? (
        <span className="multiplier-locked-mark multiplier-locked-mark--block" title="Blocked this week — earns no points">
          Blocked
        </span>
      ) : null}
    </span>
  );
}
