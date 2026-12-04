import { showResultsMetadata } from "@/lib/event-results/showResultsHub";
import { ShowResultsHubPage } from "../ShowResultsHubPage";

export const revalidate = 120;

export function generateMetadata() {
  return showResultsMetadata("smackdown");
}

export default function SmackDownResultsPage() {
  return <ShowResultsHubPage show="smackdown" />;
}
