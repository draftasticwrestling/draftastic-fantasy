"use client";

import type { ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { canNavigateBack } from "./navigationOrigin";

type HistoryBackButtonProps = {
  fallbackHref?: string;
  className?: string;
};

/** ESPN-style back control: always returns to the previous in-app page. */
export function HistoryBackButton({
  fallbackHref = "/",
  className = "nav-history-back",
}: HistoryBackButtonProps) {
  const pathname = usePathname() ?? "";
  const router = useRouter();

  if (pathname === "/" || pathname === "/coming-soon") return null;

  return (
    <button
      type="button"
      className={className}
      aria-label="Back"
      onClick={() => {
        if (canNavigateBack()) {
          router.back();
          return;
        }
        router.push(fallbackHref);
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M15 5 8 12l7 7"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}

type HistoryBackLinkProps = {
  fallbackHref: string;
  className?: string;
  children?: ReactNode;
};

/** In-page back link that follows history, with a parent URL if this tab has no prior page. */
export function HistoryBackLink({
  fallbackHref,
  className = "app-link",
  children = "Back",
}: HistoryBackLinkProps) {
  const router = useRouter();

  return (
    <a
      href={fallbackHref}
      className={className}
      onClick={(event) => {
        event.preventDefault();
        if (canNavigateBack()) {
          router.back();
          return;
        }
        router.push(fallbackHref);
      }}
    >
      {children}
    </a>
  );
}
