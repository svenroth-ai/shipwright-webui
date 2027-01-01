/*
 * ProjectCreatePhoneMenu — phone "+ New" flat drill-down
 * (iterate-2026-06-15 phone-header-polish #1).
 *
 * Verifies the drill-down state machine that replaces the off-screen side
 * submenu on phones: open → project list → tap project (REPLACES content with
 * its actions, menu stays open) → back → tap action → onSelect(action,
 * projectId). Per-project actions resolve from the seeded React Query cache
 * (no fetch), mirroring ProjectCreateCascade.test.tsx.
 */

import { describe, it, expect, vi, beforeAll, afterEach } from "vitest";
import { render, screen, cleanup, within, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

import { ProjectCreatePhoneMenu } from "./ProjectCreatePhoneMenu";
import type { ActionDefinition, ResolvedProjectActions } from "../../lib/externalApi";
import type { Project } from "../../types";

beforeAll(() => {
  const proto = Element.prototype as unknown as Record<string, unknown>;
  if (!proto.hasPointerCapture) proto.hasPointerCapture = () => false;
  if (!proto.setPointerCapture) proto.setPointerCapture = () => {};
  if (!proto.releasePointerCapture) proto.releasePointerCapture = () => {};
  if (!proto.scrollIntoView) proto.scrollIntoView = () => {};
});
afterEach(() => cleanup());

const TASK: ActionDefinition = { id: "new-task", label: "New task", kind: "external_launch", command_template: "x" };
const ITERATE: ActionDefinition = { id: "new-iterate", label: "New iterate", kind: "external_launch", command_template: "z" };
const PLAIN: ActionDefinition = { id: "new-plain", label: "Plain session", kind: "external_launch", command_template: "p" };

function resolved(actions: ActionDefinition[]): ResolvedProjectActions {
  return {
    actions, phases: [], defaults: { autonomy: "guided" },
    preview: { enabled: false, command: null, port: null, ready_path: null, ready_timeout_seconds: null },
    diagnostics: [],
  };
}
const PROJECTS: Project[] = [
  { id: "p1", name: "Webui", path: "/p1", profile: "x", status: "active", lastActive: "2026-06-01", createdAt: "2026-01-01" },
  { id: "p2", name: "Content", path: "/p2", profile: "x", status: "active", lastActive: "2026-05-01", createdAt: "2026-01-01" },
];

function renderMenu(projects: Project[], onSelect = vi.fn()) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["project-actions", "p1"], resolved([TASK, ITERATE, PLAIN]));
  vi.stubGlobal("fetch", vi.fn(() => new Promise(() => {})));
  render(
    <MemoryRouter>
      <QueryClientProvider client={qc}>
        <ProjectCreatePhoneMenu projects={projects} onSelect={onSelect} />
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { onSelect };
}

describe("ProjectCreatePhoneMenu (phone #1)", () => {
  // FR-01.51 — the phone trigger stays ENABLED at zero projects too: the
  // guided front door + register-manually need no project (iterate-2026-07-23-
  // intent-launcher-front-door). Was disabled-at-zero.
  // @covers FR-01.51
  it("trigger stays enabled with zero projects (front door)", () => {
    renderMenu([]);
    expect((screen.getByTestId("create-menu-cascade-trigger") as HTMLButtonElement).disabled).toBe(false);
  });

  // @covers FR-01.38
  it("drills project → actions in the SAME downward popup (no side submenu), then back", async () => {
    const user = userEvent.setup();
    renderMenu(PROJECTS);
    await user.click(screen.getByTestId("create-menu-cascade-trigger"));
    const content = await screen.findByTestId("create-menu-cascade-content");
    // Level 1: projects.
    expect(within(content).getByTestId("create-menu-cascade-project-p1")).toBeTruthy();
    // Drill into p1 — content REPLACES with p1's actions, menu stays open.
    await user.click(screen.getByTestId("create-menu-cascade-project-p1"));
    expect(await screen.findByTestId("create-menu-cascade-action-p1-new-task")).toBeTruthy();
    expect(screen.getByTestId("create-menu-cascade-action-p1-new-iterate")).toBeTruthy();
    // new-plain is filtered out of the create list.
    expect(screen.queryByTestId("create-menu-cascade-action-p1-new-plain")).toBeNull();
    // Project list is gone (replaced, not a side submenu).
    expect(screen.queryByTestId("create-menu-cascade-project-p2")).toBeNull();
    // Back returns to the project list.
    await user.click(screen.getByTestId("create-menu-phone-back"));
    expect(await screen.findByTestId("create-menu-cascade-project-p2")).toBeTruthy();
  });

  // @covers FR-01.38
  it("selecting an action calls onSelect(action, projectId)", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderMenu(PROJECTS);
    await user.click(screen.getByTestId("create-menu-cascade-trigger"));
    await user.click(await screen.findByTestId("create-menu-cascade-project-p1"));
    await user.click(await screen.findByTestId("create-menu-cascade-action-p1-new-task"));
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(TASK, "p1"));
  });

  // @covers FR-01.51 — the guided front door + register-manually frame the list.
  it("shows the guided wizard + register-manually at the project-list level", async () => {
    const user = userEvent.setup();
    renderMenu(PROJECTS);
    await user.click(screen.getByTestId("create-menu-cascade-trigger"));
    const content = await screen.findByTestId("create-menu-cascade-content");
    expect(within(content).getByTestId("create-menu-guided")).toBeTruthy();
    expect(
      within(content).getByTestId("create-menu-register-manually"),
    ).toBeTruthy();
  });

  /* Sven 2026-07-21 — the phone presentation is the SAME All-Projects "New"
   * button, so it carries the same standard as the desktop cascade. Rationale
   * for the class-level assertion: see ProjectCreateCascade.test.tsx. */
  // @covers FR-01.38
  it("trigger carries the canonical .btn-primary, not a hand-rolled box", () => {
    renderMenu(PROJECTS);
    const trigger = screen.getByTestId("create-menu-cascade-trigger");
    expect(trigger).toHaveClass("btn-primary");
    expect(trigger.className).not.toContain("bg-[var(--color-primary)]");
    expect(screen.getByTestId("create-menu-cascade").className).not.toContain(
      "border-[1.5px]",
    );
  });

  // iterate-2026-09-09-phone-touch-targets-plus-cta — this component only
  // ever renders on phone (ProjectCreateCascade swaps it in under
  // useIsPhoneViewport()), so its icon-only trigger is unconditional, unlike
  // CreateMenuSplitButton's iconOnly prop-driven branch.
  it("trigger is icon-only with the accessible name carried on aria-label alone", () => {
    renderMenu(PROJECTS);
    const trigger = screen.getByTestId("create-menu-cascade-trigger");
    expect(trigger).toHaveClass("btn-primary--icon-only");
    expect(trigger).toHaveTextContent("");
    expect(trigger).toHaveAccessibleName("New — choose a project");
  });
});
