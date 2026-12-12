import Link from "next/link";

function HeadlineMarks({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 12" width="16" height="12" aria-hidden="true">
      <path
        d="M1 1.5h14M1 6h14M1 10.5h7"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.35"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** ESPN-style headline: three lines and a text link, no image. */
export function HubHeadlineRow({
  href,
  title,
  tone = "default",
}: {
  href: string;
  title: string;
  tone?: "default" | "on-dark";
}) {
  return (
    <Link href={href} className={`hub-headline-row${tone === "on-dark" ? " hub-headline-row--on-dark" : ""}`}>
      <HeadlineMarks className="hub-headline-row-icon" />
      <span className="hub-headline-row-title">{title}</span>
    </Link>
  );
}
