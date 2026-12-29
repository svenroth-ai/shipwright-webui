import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { computeFacets } from "../../lib/triageFacets";
import type { TriageItem } from "../../lib/triageApi";
import { SeverityBadge } from "./TriageBadgeUI";
import { SeverityNumber } from "./TriageSeverityNumber";

const none = "" as TriageItem["severity"];

describe("a finding without a severity", () => {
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
});
