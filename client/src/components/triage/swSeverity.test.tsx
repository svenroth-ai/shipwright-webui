import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { computeFacets } from "../../lib/triageFacets";
import { sortEntries } from "../../lib/triageFilterSort";
import { groupEntries } from "../../lib/triageGrouping";
import type { TriageItem } from "../../lib/triageApi";
import { SeverityBadge } from "./TriageBadgeUI";
import { SeverityNumber } from "./TriageSeverityNumber";
import { TriageQuickEdit } from "./TriageQuickEdit";
import { TriageDetailActions } from "./TriageDetailActions";

const none = "" as TriageItem["severity"];

describe("a finding without a severity", () => {
  // @covers FR-01.30
  it("starts nothing from its details, and a notice row has no action", () => {
    const actions = (sw: "finding" | "notice") =>
      render(
        <QueryClientProvider client={new QueryClient()}>
          <TriageDetailActions
            projectId="p" itemId="F-1" reason="" fixNowSecondary={false} fixNowLoading={false} dismissing={false}
            writeDisabled writeDisabledReason="read only" sw={sw}
            onFixNow={() => {}} onDismiss={() => {}} onPromote={() => {}} onEdit={() => {}} onSnoozed={() => {}}
          />
        </QueryClientProvider>,
      );
    const finding = actions("finding");
    expect(finding.getByTestId("triage-fix-now")).toBeDisabled();
    finding.unmount();
    expect(actions("notice").container).toBeEmptyDOMElement();
  });

  // @covers FR-01.30
  it("cannot be edited", () => {
    const item = { id: "F-1", severity: none, suggestedPriority: "" } as unknown as TriageItem;
    const { getByRole } = render(
      <QueryClientProvider client={new QueryClient()}>
        <TriageQuickEdit projectId="p" item={item} iconOnly />
      </QueryClientProvider>,
    );
    expect(getByRole("button")).toBeDisabled();
  });

  // @covers FR-01.30
  it("draws no severity element and offers no filter option", () => {
    const { container } = render(
      <>
        <SeverityBadge severity={none} spelled />
        <SeverityNumber severity={none} />
      </>,
    );
    expect(container).toBeEmptyDOMElement();
    const item = { severity: none, source: "local", suggestedPriority: "", suggestedDomain: "" } as unknown as TriageItem;
    const facets = computeFacets([{ projectId: "p", item }]);
    expect(Object.keys(facets.severities)).toEqual([]);
    expect(Object.keys(facets.priorities)).toEqual([]);
    expect(Object.keys(facets.domains)).toEqual([]);
  });

  // @covers FR-01.30
  it("sorts after P3 and groups under Unset", () => {
    const entry = (id: string, suggestedPriority: string) => ({
      projectId: "p",
      item: { id, severity: none, suggestedPriority, title: id, ts: "2026-12-01T00:00:00Z", source: "local" } as unknown as TriageItem,
    });
    const all = [entry("none", ""), entry("p3", "P3")];
    const sorted = sortEntries(all, { primary: { key: "priority", direction: "desc" }, secondary: { key: "modified", direction: "desc" } });
    expect(sorted.map((e) => e.item.id)).toEqual(["p3", "none"]);
    expect(groupEntries([all[0]], "priority", [], (v) => v)[0].label).toBe("Unset");
    expect(groupEntries([all[0]], "severity", [], (v) => v)[0].label).toBe("Unset");
  });
});
