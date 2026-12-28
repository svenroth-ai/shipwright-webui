import type { AssistantPageView } from "../../../lib/assistantApi";
import type { ReviewRule, WorkSnapshot } from "../../../lib/workApi";
import { ProcessPlan } from "./ProcessPlan";
function ruleScope(rule: ReviewRule): string {
  if (rule.scope === "all") return "Every output";
  return rule.scope === "extensions"
    ? rule.values.map((value) => `.${value}`).join(", ")
    : rule.values.join(", ");
}

export function WorkRules({
  work,
  view,
  nameOf,
  onEditRules,
  processOutline,
  finalLabel,
}: {
  work: WorkSnapshot;
  view: AssistantPageView;
  nameOf: (id: string) => string;
  onEditRules?: () => void;
  processOutline?: string[];
  finalLabel: string;
}) {
  return (
    <div className="work-review-grid work-rules-grid">
      <div className="work-card">
        {work.workPlan !== undefined && (
          <ProcessPlan view={view} work={work} nameOf={nameOf} finalLabel={finalLabel} />
        )}
        <div className="work-section-heading">
          <h3>Required reviews</h3>
          {onEditRules && (
            <button type="button" className="ax-btn2" onClick={onEditRules}>
              Edit review rules
            </button>
          )}
        </div>
        {work.reviewRules.length === 0 ? (
          <p className="work-muted">No required reviews configured.</p>
        ) : (
          <ul className="work-rule-list">
            {work.reviewRules.map((rule, i) => (
              <li key={i}>
                <strong>{nameOf(rule.reviewer)}</strong>
                <span className="work-muted">{ruleScope(rule)}</span>
                <p>{rule.brief}</p>
              </li>
            ))}
          </ul>
        )}
        {processOutline?.length ? (
          <section className="work-process">
            <h3>Suggested process</h3>
            <p className="work-muted">The skill’s guidance. Current work shows what actually happened.</p>
            <ol>
              {processOutline.map((step, i) => (
                <li key={i}>{step}</li>
              ))}
            </ol>
          </section>
        ) : null}
      </div>
      <aside className="work-card work-summary">
        <h3>Responsibility</h3>
        <strong>{view.name}</strong>
        <p>Owns its work and can request permitted help.</p>
        <hr />
        <h3>{finalLabel}</h3>
        <p>{view.approver?.name ?? "You"}</p>
        <p className="work-muted">
          Required reviews must be complete for the submitted version. Optional feedback may inform the work.
        </p>
      </aside>
    </div>
  );
}
