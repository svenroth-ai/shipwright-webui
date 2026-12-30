/*
 * DrawerDetail — what "Why an A?" shows inside the grade card (FR-01.38): the
 * verdict, every dimension with its signal, the grade trend (only when the run
 * log holds at least two scored snapshots) and the way to the full control
 * record, which also carries the CI security section.
 */

import { InertForProject } from "../external/inertContent";
import { useState } from "react";

import { useProjectRuns } from "../../hooks/useRunData";
import type { ComplianceData } from "../../lib/complianceApi";
import { ComplianceDetailModal } from "../compliance/ComplianceDetailModal";
import { DIMENSION_WORD, dimensionState } from "./gradeTone";

const TREND_POINTS = 12;

export function DrawerDetail({ projectId, data }: { projectId: string; data: ComplianceData }) {
  const { data: runs } = useProjectRuns(projectId);
  const [record, setRecord] = useState(false);
  const { grade, score, verdict, generatedAt, controlVerdictMarkdown, ciSecurityMarkdown } = data;
  const dimensions = data.dimensions ?? [];
  const trend = (runs?.status === "ok" ? runs.gradeTrend : [])
    .filter((s) => typeof s.score === "number")
    .sort((a, b) => (a.ts ?? "").localeCompare(b.ts ?? ""))
    .slice(-TREND_POINTS)
    .map((s) => s.score as number);

  return (
    <div className="sl-detail" data-testid="captains-drawer-detail">
      <p className="sl-verdict">
        {grade} ({score}/100). {verdict}
      </p>

      {dimensions.length > 0 && (
        <ul className="sl-crit" aria-label="Criteria in detail">
          {dimensions.map((d) => (
            <li key={d.key} data-state={dimensionState(d.pct)}>
              <div className="sl-crit-top">
                <span className="sl-crit-k">{d.label}</span>
                <span className="sl-crit-v">{DIMENSION_WORD[dimensionState(d.pct)]}</span>
              </div>
              <span className="sl-sub-bar sl-crit-bar" aria-hidden="true">
                <i style={{ width: d.pct != null ? `${d.pct}%` : 0 }} />
              </span>
              <div className="sl-crit-s">{d.value}</div>
            </li>
          ))}
        </ul>
      )}

      {trend.length > 1 && (
        <div className="sl-trend" data-testid="captains-drawer-trend">
          <span className="sl-eyebrow">Grade trend</span>
          <span
            className="sl-spark"
            role="img"
            aria-label={`Grade trend from ${trend[0]} to ${trend[trend.length - 1]}`}
          >
            {trend.map((v, i) => (
              <i key={i} style={{ height: `${Math.min(100, Math.max(6, v))}%` }} />
            ))}
          </span>
          <span className="sl-meta">
            {trend[0]} → {trend[trend.length - 1]}
          </span>
        </div>
      )}

      <button
        type="button"
        className="btn-outline sl-record"
        data-testid="captains-drawer-record"
        onClick={() => setRecord(true)}
      >
        Full control record
      </button>

      <InertForProject projectId={projectId}>
        <ComplianceDetailModal
          open={record}
          onOpenChange={setRecord}
          grade={grade}
          score={score}
          generatedAt={generatedAt}
          controlVerdictMarkdown={controlVerdictMarkdown}
          ciSecurityMarkdown={ciSecurityMarkdown}
        />
      </InertForProject>
    </div>
  );
}
