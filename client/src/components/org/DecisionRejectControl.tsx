/*
 * DecisionRejectControl — the Reject action of a proposed entry and its
 * confirmation step (campaign shadow-proposals-webui, W3). Reject removes
 * the entry and leaves an audit record, so it asks first; the confirm
 * button is disabled while the request is in flight (double click = one).
 */
import { useRef, useState } from "react";

const BTN =
  "rounded-[6px] border border-[var(--color-border,#e0dbd4)] px-2 py-1 text-[12px] hover:bg-[var(--color-muted-bg,#ede8e1)] disabled:opacity-50";

export function DecisionRejectControl({
  rowKey,
  pending,
  locked = false,
  onReject,
  sharedButtons = false,
  learning = false,
  dismiss=false,
  confirming,
  setConfirming,
}: {
  rowKey: string;
  /** An action on this row is running. */
  pending: boolean;
  /** The row changed under the operator and was not acknowledged yet: no decision can be started. */
  locked?: boolean;
  onReject: (reason: string) => void;
  sharedButtons?: boolean;
  learning?: boolean;
  dismiss?:boolean;
  confirming: boolean;
  setConfirming: (value: boolean) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [reason, setReason] = useState("");
  const Reason = learning ? "textarea" : "input";
  const buttonClass = sharedButtons ? "btn-outline btn-row-level" : BTN;

  if (!confirming) {
    return (
      <button
        type="button"
        data-testid={`org-decisions-proposed-reject-${rowKey}`}
        disabled={pending || locked}
        ref={trigger}
        onClick={() => setConfirming(true)}
        className={buttonClass}
      >
        {dismiss?"Dismiss":"Reject"}
      </button>
    );
  }
  return (
    <div
      role="group"
      aria-label="Confirm reject"
      className="col-span-full flex w-full flex-col gap-1.5"
      data-testid={`org-decisions-proposed-reject-confirm-${rowKey}`}
    >
      {learning && <strong>{dismiss?"Dismiss this learning?":"Reject this learning?"}</strong>}
      <label className="text-[12px]" style={{ color: "var(--color-muted, #6b7280)" }}>
        {dismiss?"Reason for dismissal (optional)":"Reason for rejection (optional)"}
        <span className="mt-1 block font-normal">Assistants can read the reason. Use your own words.</span>
        <Reason
          autoFocus={learning}
          maxLength={600}
          value={reason}
          disabled={pending || locked}
          onChange={(e) => setReason(e.target.value.replace(/[\r\n]+/g, " "))}
          data-testid={`org-decisions-proposed-reject-reason-${rowKey}`}
          className={learning ? "org-control learning-note mt-1" : sharedButtons ? "org-control mt-1" : "mt-0.5 block w-full rounded-[6px] border border-[var(--color-border,#e0dbd4)] px-2 py-1 text-[12px]"}
        />
      </label>
      {learning&&<div className="flex flex-wrap gap-2" aria-label="Suggested feedback reasons">
        {["Already known", "Outside this assistant’s learning focus", "Only applies to this specific situation"].map(suggestion=><button key={suggestion} type="button" className="btn-outline btn-row-level" disabled={pending||locked} onClick={()=>setReason(suggestion)}>{suggestion}</button>)}
      </div>}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid={`org-decisions-proposed-reject-confirm-btn-${rowKey}`}
          disabled={pending || locked}
          onClick={() => onReject(reason)}
          className={learning ? buttonClass + " btn-outline--danger" : buttonClass}
        >
          {pending ? (dismiss?"Dismissing…":"Rejecting…") : dismiss?"Dismiss learning":learning ? "Reject learning" : "Confirm reject"}
        </button>
        <button type="button" disabled={pending} onClick={() => {
          if (learning) setReason("");
          setConfirming(false);
          if (learning) requestAnimationFrame(() => trigger.current?.focus());
        }} className={buttonClass}>
          Cancel
        </button>
      </div>
    </div>
  );
}
