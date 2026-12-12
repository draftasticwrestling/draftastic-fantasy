"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { getPreviousPath } from "../navigationOrigin";

function subscribe() {
  return () => {};
}

function backTarget(previous: string | null): { href: string; label: string; useHistory: boolean } {
  if (previous == null) return { href: "/", label: "← Home", useHistory: false };
  if (previous === "/") return { href: "/", label: "← Home", useHistory: true };
  if (previous === "/news") return { href: "/news", label: "← News", useHistory: true };
  return { href: "/", label: "← Back", useHistory: true };
}

/** Return link matches the page that opened the article. Home is the default. */
export function ArticleBackNav() {
  const previous = useSyncExternalStore(subscribe, getPreviousPath, () => null);
  const primary = backTarget(previous);

  return (
    <p className="news-article-nav">
      <Link
        href={primary.href}
        className="app-link"
        onClick={(event) => {
          if (!primary.useHistory) return;
          event.preventDefault();
          window.history.back();
        }}
      >
        {primary.label}
      </Link>
      {previous === "/news" ? (
        <Link href="/" className="app-link news-article-nav-secondary">
          Home
        </Link>
      ) : (
        <Link href="/news" className="app-link news-article-nav-secondary">
          News
        </Link>
      )}
    </p>
  );
}
