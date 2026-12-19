"use client";

import Link from "next/link";
import { HistoryBackLink } from "../HistoryBackButton";

/** Return link follows the pages that opened the article. News stays available as a shortcut. */
export function ArticleBackNav() {
  return (
    <p className="news-article-nav">
      <HistoryBackLink fallbackHref="/news">← Back</HistoryBackLink>
      <Link href="/news" className="app-link news-article-nav-secondary">
        News
      </Link>
    </p>
  );
}
