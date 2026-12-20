import { useQuery } from "@tanstack/react-query";
import { fetchOrgOnboarding } from "../lib/assistantWizardApi";

export const ORG_ONBOARDING_QUERY_KEY = ["org-onboarding"] as const;

export function useOrgOnboardingStatus(enabled = true) {
  return useQuery({ queryKey: ORG_ONBOARDING_QUERY_KEY, queryFn: fetchOrgOnboarding, staleTime: 0, retry: false, enabled });
}

export const setupAccessHelp = "Open Command Center on the host computer, or use its Tailscale HTTPS address while signed in to Tailscale with the account that owns the host.";

const help: Record<string, string> = {
  "setup-access-required": setupAccessHelp,
  "daemon-config": "Leadwright needs its local organisation configuration.",
  "setup-input": "Choose Local only or enter the full paths of the cloud folders to protect.",
  "setup-access": "Leadwright could not confirm cloud folder protection. Check local setup on the host.",
  "setup-conflict": "The local configuration changed during the request. Check setup and try again.",
  "setup-folders": "Use existing local directories with no links or junctions in their paths.",
  "setup-unavailable": "Check that a compatible Leadwright is installed on the host and try again.",
  "setup-call-failed": "Leadwright did not confirm the request. Check the current setup before retrying.",
  "setup-layout": "Leadwright could not verify its local organisation folder.",
  "setup-prerequisites": "Leadwright could not finish checking host prerequisites.",
  "setup-publish": "Leadwright could not publish the new settings. Check the current setup before retrying.",
  "install-missing": "Install Leadwright and Shipwright Skill Check beside Command Center, then redeploy Command Center on the host.",
  "observer-skill-missing": "Watcher support is missing. Update Leadwright on the host, or add an existing skill folder to finish setup for other assistants.",
  "skill-check-root-unset": "The host configuration needs a trusted Shipwright Skill Check checkout.",
  "skill-check-root-unusable": "Install Shipwright Skill Check beside Leadwright or set its location in the host deployment.",
  "skill-check-python-missing": "Install Python 3.10 or later on the host to enable skill checks.",
  "secrets-dir": "Leadwright needs a private credential folder outside the organisation, Claude Code, synced folders and assistant folders. Ask the host administrator to check where Leadwright stores its credentials.",
  "secrets-dir-conflict": "A credential folder already exists on the host. Ask the host administrator which organisation owns it. If it belongs to this organisation, restore its original configuration and check again.",
  credentials: "The local operator and daemon credentials could not be verified.",
};

export function setupFindingText(finding: string): string {
  return help[finding] ?? `Check the Leadwright prerequisite “${finding}” on the host.`;
}
