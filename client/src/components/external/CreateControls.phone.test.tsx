/*
 * On a phone the board header offers ONE "+": plain Claude, preview and every
 * other way to start sit in its menu (FR-01.38).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { CreateControls } from "./CreateControls";
import type { ActionDefinition } from "../../lib/externalApi";
import type { Project } from "../../types";

vi.mock("../../hooks/useWidthClass", () => ({ useWidthClass: () => "compact" }));
vi.mock("../../hooks/useIsCompactViewport", () => ({ useIsPhoneViewport: () => true }));
const startPreview = vi.fn(() => new Promise<{ url: string }>(() => {}));
vi.mock("../../lib/externalApi", async (orig) => ({
  ...(await orig<typeof import("../../lib/externalApi")>()),
  startPreview: () => startPreview(),
}));

const ACTIONS: ActionDefinition[] = [
  { id: "new-task", label: "New task", kind: "external_launch", command_template: "x" },
  { id: "new-plain", label: "Plain Claude", kind: "external_launch", command_template: "p" },
];
const PROJECT: Project = { id: "p1", name: "Webui", path: "/p1", profile: "x", status: "active", lastActive: "2026-06-01", createdAt: "2026-01-01" };

const onSelect = vi.fn();
const base = {
  realProjects: [PROJECT],
  actionsList: ACTIONS,
  actionsLoading: false,
  previewEnabled: true,
  previewReadyTimeoutSeconds: null,
  resolvedProjectId: "p1",
  onSelect,
};

const wrap = (ui: React.ReactNode) =>
  render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>
    </MemoryRouter>,
  );

const openMenu = (testId: string) =>
  fireEvent.keyDown(screen.getByTestId(testId), { key: "Enter" });

describe("CreateControls on a phone", () => {
  beforeEach(() => onSelect.mockClear());
  afterEach(() => cleanup());

  // @covers FR-01.38
  it("shows only the plus for one project and offers plain Claude and preview inside it", () => {
    wrap(<CreateControls {...base} activeProjectId="p1" />);
    expect(screen.queryByTestId("create-menu-primary")).toBeNull();
    expect(screen.queryByTestId("plain-claude-button")).toBeNull();
    expect(screen.queryByTestId("preview-button")).toBeNull();
    openMenu("create-menu-caret");
    expect(screen.getByTestId("preview-button")).toBeTruthy();
    expect(screen.getByTestId("create-menu-item-new-task")).toBeTruthy();
    fireEvent.click(screen.getByTestId("plain-claude-button"));
    expect(onSelect).toHaveBeenCalledWith(ACTIONS[1]);
  });

  // @covers FR-01.38
  it("keeps the plus usable when plain Claude is the only action", () => {
    wrap(<CreateControls {...base} actionsList={[ACTIONS[1]]} activeProjectId="p1" />);
    expect((screen.getByTestId("create-menu-caret") as HTMLButtonElement).disabled).toBe(false);
  });

  // @covers FR-01.38
  it("offers plain Claude inside the all-projects plus", () => {
    wrap(<CreateControls {...base} activeProjectId={null} />);
    // not a second header button: the entry appears only inside the opened menu
    expect(screen.queryByTestId("plain-cascade-trigger")).toBeNull();
    openMenu("create-menu-cascade-trigger");
    fireEvent.click(screen.getByTestId("plain-cascade-trigger"));
    expect(screen.getByTestId("create-menu-phone-back")).toBeTruthy();
  });

  // @covers FR-01.38
  it.each([
    ["a project fallback for Unassigned", { activeProjectId: "__unassigned__" }],
    ["preview switched off", { activeProjectId: "p1", previewEnabled: false }],
  ])("offers no preview with %s", (_label, over) => {
    wrap(<CreateControls {...base} {...over} />);
    openMenu("create-menu-caret");
    expect(screen.getByTestId("plain-claude-button")).toBeTruthy();
    expect(screen.queryByTestId("preview-button")).toBeNull();
  });

  // @covers FR-01.38
  it("does not start the preview a second time while it is starting", () => {
    wrap(<CreateControls {...base} activeProjectId="p1" />);
    openMenu("create-menu-caret");
    fireEvent.click(screen.getByTestId("preview-button"));
    openMenu("create-menu-caret");
    const item = screen.getByTestId("preview-button");
    expect(item.getAttribute("aria-disabled")).toBe("true");
    expect(item.textContent).toContain("Starting preview");
    fireEvent.click(item);
    expect(startPreview).toHaveBeenCalledTimes(1);
  });
});
