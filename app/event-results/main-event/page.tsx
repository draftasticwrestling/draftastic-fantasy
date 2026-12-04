import { showResultsMetadata } from "@/lib/event-results/showResultsHub";
import { ShowResultsHubPage } from "../ShowResultsHubPage";

export const revalidate = 120;

export function generateMetadata() {
  return showResultsMetadata("main-event");
}

export default function MainEventResultsPage() {
  return <ShowResultsHubPage show="main-event" />;
}
