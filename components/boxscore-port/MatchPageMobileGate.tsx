"use client";

import { useLayoutEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { isMatchPageMobileViewport } from "./matchPageMobile";

/** Sends phone-width visits back to the event. The match page itself is hidden in CSS until then. */
export default function MatchPageMobileGate({
  eventHref,
  children,
}: {
  eventHref: string;
  children: ReactNode;
}) {
  const router = useRouter();

  useLayoutEffect(() => {
    const leaveIfNarrow = () => {
      if (isMatchPageMobileViewport()) router.replace(eventHref);
    };
    leaveIfNarrow();
    window.addEventListener("resize", leaveIfNarrow);
    return () => window.removeEventListener("resize", leaveIfNarrow);
  }, [eventHref, router]);

  return <div className="match-detail-page">{children}</div>;
}
