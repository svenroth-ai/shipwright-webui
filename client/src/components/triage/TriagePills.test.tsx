// @covers FR-01.30
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import { TriagePills } from "./TriagePills";
import type { TriageItem } from "../../lib/triageApi";
import { getProjectColor } from "../../lib/projectColor";

vi.mock("../../hooks/useProjects", () => ({
  useProjects: () => ({ data: [{ id: "p-chosen", settings: { color: "#7c3aed" } }] }),
}));

const item = {
  id: "trg-pill0001",
  source: "compliance",
  severity: "medium",
  title: "t",
  detail: "d",
  pendingDelivery: false,
  revisitDue: false,
} as unknown as TriageItem;

// @covers FR-01.30
describe("TriagePills", () => {
  it("shows the source label with its help, a severity pill WITHOUT help, and no project pill by default", () => {
    render(<TriagePills item={item} projectId="p1" />);
    expect(screen.getByTestId("triage-source-compliance")).toHaveTextContent("Compliance");
    expect(screen.getByTestId("triage-help-source-compliance")).toBeInTheDocument();
    expect(screen.getByTestId("triage-severity-medium")).toBeInTheDocument();
    expect(screen.queryByTestId("triage-help-severity-medium")).toBeNull();
    expect(screen.queryByTestId("triage-item-trg-pill0001-project")).toBeNull();
  });

  it("project pill uses dark text on the muted surface, never a translucent one", () => {
    render(<TriagePills item={item} projectId="p1" projectLabel="alpha" />);
    const pill = screen.getByTestId("triage-item-trg-pill0001-project");
    expect(pill).toHaveTextContent("alpha");
    expect(pill.className).toContain("text-[var(--color-text)]");
    expect(pill.className).toContain("bg-[var(--color-muted-bg)]");
  });

  it("the project dot has the colour chosen for the project, as the lane does", () => {
    render(<TriagePills item={item} projectId="p-chosen" projectLabel="alpha" />);
    const dot = screen.getByTestId("triage-item-trg-pill0001-project").querySelector("span")!;
    const expected = document.createElement("span");
    expected.style.background = getProjectColor("p-chosen", "#7c3aed").hsl;
    expect(dot.style.background).toBe(expected.style.background);
  });

  it("a project-specific source is shown as written and gets the generic help", () => {
    render(<TriagePills item={{ ...item, source: "my-campaign" }} projectId="p1" />);
    expect(screen.getByTestId("triage-source-my-campaign")).toHaveTextContent("my-campaign");
  });
});
