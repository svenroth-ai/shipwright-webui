/*
 * LeadwrightNotSetUp — the ONE "not set up" sentence every Leadwright page
 * shows when Leadwright's state file is absent (`useOrgChartPresence() ===
 * "absent"`; assistant-sessions WU B1 gating, extracted in WU B2 so the
 * sentence lives in one place). Never shown for a broken file: broken is not
 * absent. The caller owns the page layout around it.
 */
export function LeadwrightNotSetUp({ testId, subject }: { testId: string; subject: string }) {
  return (
    <p data-testid={testId} style={{ fontSize: 13, color: "var(--color-muted)" }}>
      No AI leads are set up yet — install <code>leadwright</code> to see {subject} here.
    </p>
  );
}
