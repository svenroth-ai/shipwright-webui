import { useQuery } from "@tanstack/react-query";
import { fetchOrgSetupPresence } from "../lib/assistantWizardApi";
import { useOrgChartPresence } from "./useOrgChartPresence";

export const ORG_SETUP_PRESENCE_QUERY_KEY = ["org-setup-presence"] as const;

export function useShowOrg(): boolean {
  const chart = useOrgChartPresence();
  const setup = useQuery({
    queryKey: ORG_SETUP_PRESENCE_QUERY_KEY, queryFn: fetchOrgSetupPresence,
    enabled: chart === "absent", staleTime: 60_000, retry: false,
  });
  return chart === "present" || chart === "broken" || (chart === "absent" && setup.data === true && !setup.isError);
}
