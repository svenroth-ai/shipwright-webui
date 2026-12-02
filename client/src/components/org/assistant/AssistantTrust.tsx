/*
 * AssistantTrust — the "Trust its approvals" switch on the assistant page's
 * "Approved by" row (assistant-sessions WU 6; AS-15, decision 8). Shown only
 * when an assistant, not the operator, approves this one's output.
 *
 * On: that approver's approvals no longer wait for the operator's confirm.
 * Only the operator switches it, through `leadwright state trust set|clear`
 * (the server passes the operator secret; nothing here sees it). Leadwright
 * warns when fewer than 10 of that approver's approvals were confirmed
 * unchanged; the switch still turns on (no block) and the warning stays under
 * the row. While the CLI runs the switch says so and cannot be clicked twice.
 * Afterwards the page is read again, so the switch shows what the state file
 * says, not what the click hoped for.
 */

import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import { cliErrorText, assistantKeys, type AssistantPageView } from "../../../lib/assistantApi";
import { ApiError } from "../../../lib/externalApi";
import { setApproverTrust, type TrustView } from "../../../lib/itemsApi";

/** Plain words for a refused switch; only a validation refusal shows Leadwright's own sentence (it names assistants, never a host path). */
export function trustErrorText(err: unknown): string {
  if (err instanceof ApiError) {
    // Operator decision 2026-12-02: switching trust ON needs the browser's Sec-Fetch-Site, which plain http never sends.
    if (err.code === "operator_route_refused" && err.payload.reason === "sec_fetch_site_missing") {
      return "Switching trust on needs a secure connection: open the Command Center over https (for example through tailscale serve) or on localhost, then try again. Nothing was changed.";
    }
    if (err.code === "operator_route_refused") return "The Command Center refused this change from this address: open it from one of its trusted addresses.";
    if (err.code === "operator_secret_unavailable") return "Leadwright's operator secret is not available to the Command Center.";
    if (err.code === "conflict") return "The assistant changed meanwhile. Reload the page and try again.";
    if (err.code === "validation" && typeof err.payload.message === "string") return err.payload.message;
  }
  return `Couldn't change trust: ${cliErrorText(err)}`;
}

export function AssistantTrust({ view }: { view: AssistantPageView }) {
  const qc = useQueryClient();
  const approver = view.approver;
  const [result, setResult] = useState<TrustView | null>(null);
  const trust = useMutation({
    mutationFn: ({ approverId, trusted }: { approverId: string; trusted: boolean }) => setApproverTrust(view.id, approverId, trusted),
    onMutate: () => setResult(null),
    onSuccess: (reply) => setResult(reply),
    // Also after a failure: a lost reply may have switched it anyway.
    onSettled: () => qc.invalidateQueries({ queryKey: assistantKeys.page(view.id) }),
  });
  if (approver === null || view.stage === "watches") return null;

  const on = view.trustsApprover;
  const label = `Trust ${approver.name}'s approvals`;
  return (
    <div className="mt-1.5" data-testid="assistant-trust">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-busy={trust.isPending || undefined}
          disabled={trust.isPending}
          onClick={() => trust.mutate({ approverId: approver.id, trusted: !on })}
          className="inline-flex items-center gap-2 rounded-full border border-[var(--line)] px-2.5 py-0.5 text-[12px] pointer-coarse:min-h-[44px]"
          data-testid="assistant-trust-switch"
        >
          <span
            aria-hidden="true"
            className={`inline-block h-2.5 w-2.5 rounded-full ${on ? "bg-[var(--accent)]" : "bg-[var(--line)]"}`}
          />
          <span>{trust.isPending ? (on ? "Switching off…" : "Switching on…") : label}</span>
        </button>
        <span className="text-[12px] text-[var(--muted)]">{on ? "While it acts, its approvals count without your confirm." : "Its approvals wait for your confirm."}</span>
      </div>
      {trust.isError && (
        <p className="m-0 mt-1 text-[12px]" role="alert" data-testid="assistant-trust-error">
          {trustErrorText(trust.error)}
        </p>
      )}
      {result?.warning != null && (
        <p className="m-0 mt-1 text-[12px] text-[var(--warn)]" role="status" data-testid="assistant-trust-warning">
          {result.warning}
        </p>
      )}
    </div>
  );
}
