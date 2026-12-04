import { showResultsMetadata } from "@/lib/event-results/showResultsHub";
import { ShowResultsHubPage } from "../ShowResultsHubPage";

export const revalidate = 120;

export function generateMetadata() {
  return showResultsMetadata("nxt");
}

export default function NxtResultsPage() {
  return <ShowResultsHubPage show="nxt" />;
}
