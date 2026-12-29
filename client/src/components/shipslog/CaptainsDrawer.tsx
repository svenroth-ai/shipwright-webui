/*
 * CaptainsDrawer — the Ship's-Log grade card (A16, FR-01.60; FR-01.38).
 *
 * Collapsed by default: ring, eyebrow, the dimension names with short bars and
 * "Why an A?". The button opens the details INSIDE the card and closes them
 * again; the full control record (ComplianceDetailModal) is one button further.
 *
 * Provenance honesty (spec AC2):
 *   - Ring is REUSED from the wizard's GradeRing (`.gring`) — NOT a third ring
 *     implementation (A11/A08 own the ring).
 *   - Inline sub-scores render ONLY when `compliance.dimensions` is non-empty.
 *     No dimensions → ring + eyebrow only, NO bars. A full bar for a dashboard
 *     we could not parse would be a fabricated claim.
 *   - Every value comes from compliance-reader (FR-01.43/60).
 */

import { useId, useState } from "react";
import { ChevronDown } from "lucide-react";

import { useProjectCompliance } from "../../hooks/useProjectCompliance";
import { GradeRing } from "../wizard/IntentWizard/GradeRing";
import { DrawerDetail } from "./DrawerDetail";
import { DIMENSION_WORD, dimensionState, gradeTone } from "./gradeTone";

/** "an A", "an F", "a B". */
function article(grade: string): string {
  return /^[AEF]/i.test(grade) ? "an" : "a";
}

/** `sw`: a Shipwright 2.0 project, whose grade comes from `sw grade` and needs no dashboard. */
export function CaptainsDrawer({ projectId, sw }: { projectId: string; sw?: boolean }) {
  const { data } = useProjectCompliance(projectId);
  // Which project the details are open for: switching project closes them.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const open = openFor === projectId;
  const detailId = useId();

  // Ungraded (missing dashboard / still loading / invalid) → an honest slim
  // strip, never a ring at score 0. The Grade tool lives on the Projects
  // gallery + wizard; here we just state the fact.
  if (!data || data.status !== "ok") {
    return (
      <div className="sheet sl-drawer" data-testid="captains-drawer" data-graded="false">
        <div className="sl-eyebrow">The captain&rsquo;s drawer</div>
        <p className="sl-drawer-none">
          {!sw
            ? "Not graded yet — the control grade appears once this project has a compliance dashboard."
            : !data
              ? "Reading the grade…"
              : data.status === "invalid"
                ? `The grade could not be read: ${data.reason}`
                : "Not graded yet — Shipwright 2.0 could not measure any part of the grade."}
        </p>
      </div>
    );
  }

  const { grade, score, verdict } = data;
  // Defensive: a stale cache / older server could omit the additive field.
  const dimensions = data.dimensions ?? [];

  return (
    <div className="sheet sl-drawer" data-testid="captains-drawer" data-graded="true" data-tone={gradeTone(grade)}>
      <div className="sl-drawer-head">
        <GradeRing letter={grade} score={score} />
        <div className="sl-drawer-mid">
          <div className="sl-eyebrow" data-testid="captains-drawer-eyebrow">
            The captain&rsquo;s drawer · why {grade} · {score}/100
          </div>
          {dimensions.length > 0 && (
            <div className="sl-subs" data-testid="captains-drawer-subs">
              {dimensions.map((d) => (
                <span
                  className="sl-sub"
                  key={d.key}
                  title={`${d.label}: ${d.value}`}
                  data-state={dimensionState(d.pct)}
                  data-testid={`captains-drawer-sub-${d.key}`}
                >
                  <span className="sl-sub-k">{d.label}</span>
                  {/* the bar's colour, said in words */}
                  <span className="sr-only">: {DIMENSION_WORD[dimensionState(d.pct)]}</span>
                  <span className="sl-sub-bar" aria-hidden="true">
                    <i style={{ width: d.pct != null ? `${d.pct}%` : 0 }} />
                  </span>
                </span>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          className="sl-why"
          data-testid="captains-drawer-why"
          aria-expanded={open}
          aria-controls={detailId}
          onClick={() => setOpenFor(open ? null : projectId)}
          title={verdict}
        >
          Why {article(grade)} {grade}? <ChevronDown size={16} aria-hidden="true" />
        </button>
      </div>

      <div id={detailId} hidden={!open}>
        {open && <DrawerDetail projectId={projectId} data={data} />}
      </div>
    </div>
  );
}
