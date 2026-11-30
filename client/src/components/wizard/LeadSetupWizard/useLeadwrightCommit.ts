/*
 * useLeadwrightCommit — the wizard's Finish. Sends the SAME proposal +
 * `charterContent` used for the last verdict plus that verdict's
 * `proposalDigest`. Since assistant-sessions WU B2 the server answers 409
 * "moved to leadwright.json" and writes nothing (`kind: "moved"`).
 */
import { useMutation } from "@tanstack/react-query";

import { postLeadCommit, type LeadCommitResult } from "../../../lib/leadSetupWizardApi";
import type { LeadProposal } from "./buildLeadProposal";

export function useLeadwrightCommit() {
  return useMutation<
    LeadCommitResult,
    Error,
    { proposal: LeadProposal; charterContent: string; expectedProposalDigest: string }
  >({
    mutationFn: ({ proposal, charterContent, expectedProposalDigest }) =>
      postLeadCommit({
        leadId: proposal.leadId,
        lead: proposal.lead,
        daemonConfigAdditions: proposal.daemonConfigAdditions,
        charterContent,
        expectedProposalDigest,
      }),
  });
}
