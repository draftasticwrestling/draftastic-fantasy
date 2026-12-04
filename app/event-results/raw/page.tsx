import { showResultsMetadata } from "@/lib/event-results/showResultsHub";
import { ShowResultsHubPage } from "../ShowResultsHubPage";

export const revalidate = 120;

export function generateMetadata() {
  return showResultsMetadata("raw");
}

export default function RawResultsPage() {
  return <ShowResultsHubPage show="raw" />;
}
