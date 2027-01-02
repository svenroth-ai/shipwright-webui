/*
 * On a phone the board header offers ONE "+": it opens the Create sheet with
 * plain Claude, preview and every other way to start (FR-01.38).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { CreateControls } from "./CreateControls";
import type { ActionDefinition } from "../../lib/externalApi";
import type { Project } from "../../types";

vi.mock("../../hooks/useWidthClass", () => ({ useWidthClass: () => "compact" }));
let standalone = false;
vi.mock("../../lib/standaloneView", () => ({ useStandaloneView: () => standalone }));
let projectActions: unknown[] = [];
vi.mock("../../hooks/useProjectActions", () => ({
  useProjectActions: () => ({ data: { actions: projectActions }, isLoading: false }),
}));
const startPreview = vi.fn(() => new Promise<{ url: string }>(() => {}));
vi.mock("../../lib/externalApi", async (orig) => ({
  ...(await orig<typeof import("../../lib/externalApi")>()),
  startPreview: () => startPreview(),
}));

const ACTIONS: ActionDefinition[] = [
  { id: "new-task", label: "New task", kind: "external_launch", command_template: "x" },
  { id: "new-plain", label: "Plain session", kind: "external_launch", command_template: "p" },
];
const SW_ACTIONS: ActionDefinition[] = [
  { id: "new-iterate", label: "New change", kind: "external_launch", command_template: "x" },
  { id: "new-campaign", campaign: true, label: "New campaign", kind: "external_launch", command_template: "p" },
  { id: "new-plain", label: "Plain session", kind: "external_launch", command_template: "p" },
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

const openMenu = (testId: string) => fireEvent.click(screen.getByTestId(testId));
const entries = () => [...screen.getByRole("dialog").querySelectorAll(".sw-actions button")].map((b) => b.getAttribute("data-testid"));
const separators = () => screen.getByRole("dialog").querySelectorAll('[role="separator"]').length;

describe("CreateControls on a phone", () => {
  beforeEach(() => {
    onSelect.mockClear();
    standalone = false;
    projectActions = ACTIONS;
  });
  afterEach(() => cleanup());

  // @covers FR-01.38
  it("shows only the plus for one project and offers plain Claude and preview inside it", async () => {
    wrap(<CreateControls {...base} activeProjectId="p1" />);
    expect(screen.queryByTestId("create-menu-primary")).toBeNull();
    expect(screen.queryByTestId("plain-claude-button")).toBeNull();
    expect(screen.queryByTestId("preview-button")).toBeNull();
    openMenu("create-menu-caret");
    expect(screen.getByRole("dialog").textContent).toContain("Create");
    expect(entries()).toEqual(["plain-claude-button", "preview-button", "create-menu-guided", "create-menu-item-new-task", "create-menu-register-manually"]);
    expect(screen.getByTestId("plain-claude-button").textContent).toContain("no skill");
    expect(separators()).toBe(3);
    fireEvent.click(screen.getByTestId("plain-claude-button"));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(ACTIONS[1]));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // @covers FR-01.01
  it("lists New campaign right after New change, as a 2.0 project offers it", () => {
    projectActions = SW_ACTIONS;
    wrap(<CreateControls {...base} actionsList={SW_ACTIONS} activeProjectId="p1" />);
    openMenu("create-menu-caret");
    const listed = entries().filter((id) => id?.startsWith("create-menu-item-"));
    expect(listed).toEqual(["create-menu-item-new-iterate", "create-menu-item-new-campaign"]);
    expect(screen.getByTestId("create-menu-item-new-campaign").textContent).toContain("Several changes, planned with you first.");
  });

  // @covers FR-01.38
  it("starts a listed action", async () => {
    wrap(<CreateControls {...base} activeProjectId="p1" />);
    openMenu("create-menu-caret");
    fireEvent.click(screen.getByTestId("create-menu-item-new-task"));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(ACTIONS[0]));
  });

  // @covers FR-01.38
  it.each(["create-menu-guided", "create-menu-register-manually"])("closes the sheet when %s leaves the board", (id) => {
    wrap(<CreateControls {...base} activeProjectId="p1" />);
    openMenu("create-menu-caret");
    fireEvent.click(screen.getByTestId(id));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  // @covers FR-01.38
  it("offers in Standalone what the desktop offers, without a doubled separator", () => {
    standalone = true;
    wrap(<CreateControls {...base} previewEnabled={false} activeProjectId="p1" />);
    openMenu("create-menu-caret");
    expect(entries()).toEqual(["plain-claude-button", "create-menu-item-new-task", "create-menu-register-manually"]);
    expect(separators()).toBe(2);
  });

  // @covers FR-01.38
  it("offers in Standalone with only plain Claude just that", () => {
    standalone = true;
    wrap(<CreateControls {...base} previewEnabled={false} actionsList={[ACTIONS[1]]} activeProjectId="p1" />);
    openMenu("create-menu-caret");
    expect(entries()).toEqual(["plain-claude-button"]);
    expect(separators()).toBe(0);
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
    expect(entries()).toEqual(["plain-cascade-trigger", "create-menu-guided", "create-menu-cascade-project-p1", "create-menu-register-manually"]);
    fireEvent.click(screen.getByTestId("plain-cascade-trigger"));
    expect(screen.getByTestId("create-menu-phone-back")).toBeTruthy();
  });

  // @covers FR-01.38
  it("lists a chosen project's actions and starts one in that project", async () => {
    wrap(<CreateControls {...base} activeProjectId={null} />);
    openMenu("create-menu-cascade-trigger");
    fireEvent.click(screen.getByTestId("create-menu-cascade-project-p1"));
    expect(screen.queryByTestId("create-menu-cascade-action-p1-new-plain")).toBeNull();
    fireEvent.click(screen.getByTestId("create-menu-cascade-action-p1-new-task"));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(ACTIONS[0], "p1"));
    openMenu("create-menu-cascade-trigger");
    expect(screen.getByTestId("create-menu-cascade-project-p1")).toBeTruthy();
  });

  // @covers FR-01.38
  it("says so when there is no project yet", () => {
    wrap(<CreateControls {...base} realProjects={[]} activeProjectId={null} />);
    openMenu("create-menu-cascade-trigger");
    expect(screen.getByRole("dialog").textContent).toContain("No projects yet");
    expect(entries()).toEqual(["create-menu-guided", "create-menu-register-manually"]);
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
    const item = screen.getByTestId("preview-button") as HTMLButtonElement;
    expect(item.disabled).toBe(true);
    expect(item.textContent).toContain("Starting preview");
    fireEvent.click(item);
    expect(startPreview).toHaveBeenCalledTimes(1);
  });
});
