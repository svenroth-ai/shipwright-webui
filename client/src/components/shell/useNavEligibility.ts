import { useShowOrg } from "../../hooks/useShowOrg";
import { useStandaloneView } from "../../lib/standaloneView";

/**
 * Which conditional destinations the shell shows — one rule for the sidebar,
 * the phone tab bar and the More page. Org is absent ONLY on a confirmed 404
 * (FR-01.71); Triage is hidden in the Standalone view.
 */
export function useNavEligibility(): { showOrg: boolean; showTriage: boolean } {
  const showOrg = useShowOrg();
  const standaloneView = useStandaloneView();
  return { showOrg, showTriage: !standaloneView };
}
