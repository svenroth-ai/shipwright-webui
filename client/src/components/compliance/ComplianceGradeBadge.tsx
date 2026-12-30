/*
 * ComplianceGradeBadge — per-project compliance Control-Grade pill (FR-01.43).
 *
 * Self-contained: owns its own useProjectCompliance query + the detail modal,
 * so it drops into both the Projects table and the Task-Board header. Renders
 * NOTHING unless the read is `ok` (missing dashboard / invalid / loading →
 * graceful absence). Color by grade letter: A→emerald, B→amber, C-and-below→red.
 * Tooltip = verdict + "Generated: <date>" (stale-honesty). Click opens the
 * detail modal; stopPropagation so a click inside a clickable table row doesn't
 * also navigate.
 */

import { InertForProject } from "../external/inertContent";
import { useRef, useState, type ReactNode } from "react";

import { LazyPart, lazyNamed } from "../common/LazyPart";

import { useProjectCompliance } from "../../hooks/useProjectCompliance";
// The detail modal pulls the whole markdown + syntax-highlight pipeline; it loads
// on first click, not with the board (FR-01.38 first-load budget).
const ComplianceDetailModal = lazyNamed(() => import("./ComplianceDetailModal"), "ComplianceDetailModal");

function gradeClasses(grade: string): string {
  const letter = grade.charAt(0).toUpperCase();
  if (letter === "A") return "bg-ok-tint text-ok border-[var(--ok-line)]";
  if (letter === "B") return "bg-warn-tint text-warn border-[var(--warn-line)]";
  return "bg-err-tint text-err border-[var(--err-line)]";
}

export function ComplianceGradeBadge({ projectId }: { projectId: string | null | undefined }) {
  return <ComplianceGradeSlot projectId={projectId}>{(trigger) => trigger}</ComplianceGradeSlot>;
}

/** Keep the dialog mounted independently of the responsive location of its trigger. */
export function ComplianceGradeSlot({
  projectId,
  inSheet = false,
  fallbackFocus,
  children,
}: {
  projectId: string | null | undefined;
  inSheet?: boolean;
  fallbackFocus?: () => boolean;
  children: (trigger: ReactNode) => ReactNode;
}) {
  const { data } = useProjectCompliance(projectId);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [openedProjectId, setOpenedProjectId] = useState<string | null>(null);
  const [everOpened, setEverOpened] = useState(false);
  if (openedProjectId !== null && openedProjectId !== projectId) setOpenedProjectId(null);

  if (!projectId || !data || data.status !== "ok") return <>{children(null)}</>;

  const { grade, score, verdict, generatedAt } = data;
  const generatedLabel = generatedAt ? generatedAt.slice(0, 10) : "";
  const title = [verdict, generatedLabel && `Generated: ${generatedLabel}`]
    .filter(Boolean)
    .join("\n");

  const trigger = (
      <button
        ref={triggerRef}
        type="button"
        data-testid={`compliance-grade-${projectId}`}
        onClick={(e) => {
          e.stopPropagation();
          setOpenedProjectId(projectId);
          setEverOpened(true);
        }}
        title={title}
        aria-label={`Compliance grade ${grade} (${score} of 100). Click for details.`}
        className={inSheet ? "sw-action min-h-11 justify-between" : `inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold leading-none transition-colors hover:brightness-95 ${gradeClasses(grade)}`}
      >
        {inSheet ? <><span>Compliance grade</span><span className={`rounded-full border px-2 py-0.5 ${gradeClasses(grade)}`}>{grade}</span></> : grade}
      </button>
  );
  return (
    <>
      {children(trigger)}
      {everOpened && (
        <InertForProject projectId={projectId}><LazyPart>
          <ComplianceDetailModal
            open={openedProjectId === projectId}
            onOpenChange={(open) => setOpenedProjectId(open ? projectId : null)}
            aboveSheet={inSheet}
            onCloseAutoFocus={(event) => {
              const trigger = triggerRef.current;
              trigger?.focus();
              if ((trigger && document.activeElement === trigger) || fallbackFocus?.()) event.preventDefault();
            }}
            grade={grade}
            score={score}
            generatedAt={generatedAt}
            controlVerdictMarkdown={data.controlVerdictMarkdown}
            ciSecurityMarkdown={data.ciSecurityMarkdown}
          />
        </LazyPart></InertForProject>
      )}
    </>
  );
}
