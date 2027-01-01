import { useState } from "react";
import type { MaintenanceReview, MaintenanceState } from "../../../lib/skillCreatorApi";

const labels: Record<string,string> = {
  overlap:"Overlapping guidance", conflict:"Conflicting guidance", superseded:"Outdated guidance", "automatic-check":"Automatic check", other:"Improvement",
};
const sourceKinds: Record<string,string> = {
  skill:"Current skill", approved:"Approved learning", archived:"Already in the skill", shared:"Shared profile",
  pending:"Pending proposal", rejected:"Rejected decision", unconfirmed:"Unconfirmed", superseded:"Superseded decision",
};
const authoritative = new Set(["skill","approved","archived","shared"]);

export function MaintenanceReviewPanel({ state, review, busy, saved, onSelect }: {
  state: MaintenanceState; review?: MaintenanceReview; busy: boolean; saved: boolean; onSelect: (review:MaintenanceReview, ids:string[])=>void;
}) {
  const shown = saved ? state.choice?.review : review ?? state.choice?.review;
  const signature = JSON.stringify(shown);
  const [selection, setSelection] = useState<{signature:string;ids:string[]}>();
  const accepted = !state.stale && state.choice && JSON.stringify(state.choice.review) === signature ? state.choice.selected : [];
  const selected = selection && selection.signature === signature ? selection.ids : accepted;
  const selectionSaved = accepted.length > 0 && selected.length === accepted.length && selected.every(id => accepted.includes(id));
  const sources = new Map(state.sources.map(source => [source.id,source]));
  const complete = !!shown && shown.reviewed.length === sources.size && new Set(shown.reviewed).size === sources.size &&
    shown.reviewed.every(id => sources.has(id)) && shown.findings.every(finding => finding.sources.every(id => sources.has(id)) &&
      finding.authority.every(id => finding.sources.includes(id) && authoritative.has(sources.get(id)?.kind ?? "")) && (finding.unresolved || finding.authority.length > 0));
  const selectable = (finding: MaintenanceReview["findings"][number]) => !finding.unresolved && finding.authority.length > 0 && complete;
  const otherFindings = shown?.findings.filter(finding => !accepted.includes(finding.id)) ?? [];
  const renderFinding = (finding: MaintenanceReview["findings"][number]) => <div className="maintenance-finding" key={finding.id}>
      <label className="maintenance-finding-title">
        {!saved && <input type="checkbox" checked={selected.includes(finding.id)} disabled={busy || state.stale || state.incomplete || !selectable(finding)}
          onChange={event => setSelection({signature,ids:event.target.checked ? [...selected,finding.id] : selected.filter(id => id !== finding.id)})}/>}
        <span>{finding.title}</span>
      </label>
      <p className="org-meta">{labels[finding.kind] ?? "Review finding"}{finding.unresolved ? " · Needs your decision" : accepted.includes(finding.id) ? selectionSaved ? " · Selected" : " · Previously selected" : ""}</p>
      {finding.recommendation.length <= 180 && <p>{finding.recommendation}</p>}
      <details><summary>{finding.recommendation.length > 180 ? "Recommendation and sources" : "Sources"} ({finding.sources.length})</summary>
        {finding.recommendation.length > 180 && <p>{finding.recommendation}</p>}
        <ul>{finding.sources.map(id => {
          const source = sources.get(id);
          return <li key={id}>{source ? <><strong>{source.label}</strong><small>{sourceKinds[source.kind]}{finding.authority.includes(id) ? " · Supports change" : " · Context"}</small><span>{source.excerpt}</span></> : <span>Source unavailable</span>}</li>;
        })}</ul>
      </details>
    </div>;
  return <section className="creator-section-stack maintenance-review" aria-label="Whole-skill review">
    <h3>Whole-skill review</h3>
    {state.stale ? <p role="alert">The skill or its sources changed. Start a new review to use the latest version.</p>
      : state.incomplete ? <p role="alert">Some sources could not be verified. Claude can discuss the available material, but changes cannot be selected until the review is complete.</p>
      : !shown ? <p>Ask Claude to review the skill. Findings will appear here with the relevant sources.</p>
      : <p role="status">{complete ? `Reviewed ${shown.reviewed.length} of ${sources.size} sources` : "The review is incomplete. Ask Claude to finish checking the sources."}</p>}
    {shown && complete && !shown.findings.length && <p>No changes suggested. You can leave the review as it is.</p>}
    {saved ? <>
      {shown?.findings.filter(finding => accepted.includes(finding.id)).map(renderFinding)}
      {!!otherFindings.length && <details className="maintenance-other-findings">
        <summary>Other findings ({otherFindings.length})</summary>
        {otherFindings.map(renderFinding)}
      </details>}
    </> : shown?.findings.map(renderFinding)}
    {!saved && !selectionSaved && !!shown?.findings.length && <button type="button" className="btn-primary" disabled={busy || state.stale || state.incomplete || !complete || !selected.length || selected.some(id => !shown.findings.some(f => f.id === id && selectable(f)))}
      onClick={()=>onSelect(shown, selected)}>Use selected recommendations ({selected.length})</button>}
    {!saved && selectionSaved && <p className="org-meta">Your selected recommendations are saved.</p>}
    {!saved && !!state.choice && !selectionSaved && !state.stale && <p className="org-meta">Your current selection has not been saved. Use selected recommendations to apply it.</p>}
  </section>;
}
