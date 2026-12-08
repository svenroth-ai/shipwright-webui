/*
 * ShipsLogSpecsTabs (iterate-2026-08-31-shipslog-documents-panel) — the
 * Requirements / Iterate segmented control and the filter by the header search
 * text (FR-01.38; the input itself lives in the title bar).
 */

import { render, screen, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";

import { ShipsLogSpecsTabs } from "./ShipsLogSpecsTabs";
import type { ShipsLogDocRow } from "../../lib/shipsLogDocsApi";

const REQUIREMENTS: ShipsLogDocRow[] = [
  { path: ".shipwright/planning/01-adopted/spec.md", label: "01 — Adopted", when: "2026-08-29T00:00:00.000Z" },
];
const ITERATE: ShipsLogDocRow[] = [
  { path: ".shipwright/planning/iterate/2026-08-30-triage.md", label: "2026-08-30-triage.md", when: "2026-08-30T00:00:00.000Z" },
  { path: ".shipwright/planning/iterate/2026-08-01-org-page.md", label: "2026-08-01-org-page.md", when: "2026-08-01T00:00:00.000Z" },
];

describe("ShipsLogSpecsTabs", () => {
  // @covers FR-01.38
  it("defaults to the Requirements tab", () => {
    render(<ShipsLogSpecsTabs requirements={REQUIREMENTS} iterateSpecs={ITERATE} onOpen={vi.fn()} />);
    expect(screen.getByTestId("shipslog-specs-tab-requirements")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("01 — Adopted")).toBeTruthy();
    expect(screen.queryByText("2026-08-30-triage.md")).toBeNull();
  });

  // @covers FR-01.38
  it("switching to Iterate shows the mini-spec rows", async () => {
    const user = userEvent.setup();
    render(<ShipsLogSpecsTabs requirements={REQUIREMENTS} iterateSpecs={ITERATE} onOpen={vi.fn()} />);
    await user.click(screen.getByTestId("shipslog-specs-tab-iterate"));
    expect(screen.getByText("2026-08-30-triage.md")).toBeTruthy();
    expect(screen.getByText("2026-08-01-org-page.md")).toBeTruthy();
  });

  // @covers FR-01.38
  it("a search text switches to Iterate and filters by name, case-insensitive", () => {
    const view = render(<ShipsLogSpecsTabs requirements={REQUIREMENTS} iterateSpecs={ITERATE} onOpen={vi.fn()} />);
    view.rerender(<ShipsLogSpecsTabs requirements={REQUIREMENTS} iterateSpecs={ITERATE} onOpen={vi.fn()} query="TRIAGE" />);
    expect(screen.getByTestId("shipslog-specs-tab-iterate")).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("2026-08-30-triage.md")).toBeTruthy();
    expect(screen.queryByText("2026-08-01-org-page.md")).toBeNull();
    view.rerender(<ShipsLogSpecsTabs requirements={REQUIREMENTS} iterateSpecs={ITERATE} onOpen={vi.fn()} query="nothing" />);
    expect(screen.getByText("No matching iterate specs.")).toBeTruthy();
  });

  it("calls onOpen with the clicked row's path", () => {
    const onOpen = vi.fn();
    render(<ShipsLogSpecsTabs requirements={REQUIREMENTS} iterateSpecs={ITERATE} onOpen={onOpen} />);
    fireEvent.click(screen.getByTestId("shipslog-doc-.shipwright/planning/01-adopted/spec.md"));
    expect(onOpen).toHaveBeenCalledWith(".shipwright/planning/01-adopted/spec.md");
  });
});
