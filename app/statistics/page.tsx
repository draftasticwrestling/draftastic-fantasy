import type { Metadata } from "next";
import { PublicStatisticsPage } from "./PublicStatisticsPage";
import { loadPublicWrestlerStatistics } from "@/lib/publicWrestlerStatistics";
import {
  SEO_DEFAULT_OG_IMAGE_PATH,
  SEO_SITE_NAME,
} from "@/lib/seoDefaults";
import { absoluteUrl } from "@/lib/sitePublicOrigin";

export const revalidate = 300;
export const maxDuration = 120;

const title = "Statistics";
const description =
  "Browse Draftastic wrestler fantasy points, match records, and roster rates. Filter, search, and sort the full roster — no account required.";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: absoluteUrl("/statistics") },
  openGraph: {
    title: `${title} — ${SEO_SITE_NAME}`,
    description,
    url: absoluteUrl("/statistics"),
    type: "website",
    siteName: SEO_SITE_NAME,
    images: [{ url: SEO_DEFAULT_OG_IMAGE_PATH, alt: `${SEO_SITE_NAME} wrestler statistics` }],
  },
};

export default async function StatisticsPage() {
  const data = await loadPublicWrestlerStatistics();
  return <PublicStatisticsPage data={data} />;
}
