/*
 * The purple assistant pill on the board card (AS-3, campaign
 * assistant-sessions unit 1). Replaces LeadOriginGlyph (FR-04.11) and
 * ClaimChip (FR-04.22); their promises are re-asserted here.
 */
import { render, screen } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { AssistantPill, TaskCardAssistantPill } from "./TaskCardAssistantPill";
import type { ExternalTask } from "../../lib/externalApi";
import { useOrgChart } from "../../hooks/useOrgChart";

vi.mock("../../hooks/useOrgChart");
const mockedChart = vi.mocked(useOrgChart);

function chart(leads: Record<string, { name: string }> | undefined) {
  mockedChart.mockReturnValue({ data: leads ? { version: 1, po: "sven", leads } : undefined } as never);
}

function baseTask(overrides: Partial<ExternalTask> = {}): ExternalTask {
  return {
    taskId: "task-1",
    sessionUuid: "11111111-1111-1111-1111-111111111111",
    title: "Audit drift",
    cwd: "/tmp/project",
    pluginDirs: [],
    projectId: "project-001",
    state: "draft",
    createdAt: "2026-04-23T15:00:00Z",
    inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    ...overrides,
  };
}

const PILL = "task-card-assistant-task-1";
const SINCE = "task-card-assistant-since-task-1";

beforeEach(() => chart(undefined));

describe("TaskCardAssistantPill — whose session (AS-3)", () => {
  // @covers FR-01.01
  it("an operator task shows no pill", () => {
    render(<TaskCardAssistantPill task={baseTask()} />);
    expect(screen.queryByTestId(PILL)).toBeNull();
    expect(screen.queryByRole("img")).toBeNull();
  });

  // @covers FR-01.01
  it("lead-wait: or lead-dedup: alone (no origin tag) is not an assistant task", () => {
    render(<TaskCardAssistantPill task={baseTask({ tags: ["lead-wait:po", "lead-dedup:abc"] })} />);
    expect(screen.queryByTestId(PILL)).toBeNull();
  });

  // @covers FR-01.01
  it("a task an assistant created shows its NAME from the org chart in the purple pill", () => {
    chart({ "content-planner": { name: "Content planner" } });
    render(<TaskCardAssistantPill task={baseTask({ tags: ["lead:content-planner"] })} />);
    const pill = screen.getByRole("img", { name: "Assistant: Content planner" });
    expect(pill).toHaveAttribute("data-testid", PILL);
    expect(pill).toHaveTextContent("Content planner");
    expect(pill).toHaveAttribute("data-tone", "light");
    expect(pill.className).toContain("bg-[var(--assistant-tint)]");
    expect(pill.className).toContain("text-[var(--assistant)]");
  });

  // @covers FR-01.01
  it("falls back to the assistant id while the org chart is not loaded", () => {
    render(<TaskCardAssistantPill task={baseTask({ tags: ["lead:content-planner"] })} />);
    expect(screen.getByRole("img", { name: "Assistant: content-planner" })).toBeInTheDocument();
  });

  // @covers FR-01.01
  it("a claimed task shows who holds it and since when (FR-04.22's who-and-since promise)", () => {
    chart({ "po-agent": { name: "PO assistant" } });
    render(
      <TaskCardAssistantPill
        task={baseTask({ claimedBy: "po-agent", claimedAt: new Date(Date.now() - 5 * 60_000).toISOString() })}
      />,
    );
    expect(screen.getByTestId(PILL)).toHaveTextContent("PO assistant");
    expect(screen.getByTestId(SINCE)).toHaveTextContent("5m ago");
    expect(screen.getByRole("img", { name: "Assistant: PO assistant, claimed 5m ago" })).toBeInTheDocument();
  });

  // @covers FR-01.01
  it("keys off claimedBy, NOT state — still shows on a done task", () => {
    render(<TaskCardAssistantPill task={baseTask({ state: "done", claimedBy: "po-agent" })} />);
    expect(screen.getByTestId(PILL)).toHaveTextContent("po-agent");
  });

  // @covers FR-01.01
  it("no 'since' part when claimedAt is missing or unparseable, but the claim is still announced", () => {
    const { unmount } = render(<TaskCardAssistantPill task={baseTask({ claimedBy: "po-agent" })} />);
    expect(screen.queryByTestId(SINCE)).toBeNull();
    expect(screen.getByRole("img", { name: "Assistant: po-agent, claimed" })).toBeInTheDocument();
    unmount();
    render(<TaskCardAssistantPill task={baseTask({ claimedBy: "po-agent", claimedAt: "not-a-date" })} />);
    expect(screen.queryByTestId(SINCE)).toBeNull();
    expect(screen.getByRole("img", { name: "Assistant: po-agent, claimed" })).toBeInTheDocument();
  });

  // @covers FR-01.01
  it("the same assistant created and claims the task: the claim is what changes the accessible name", () => {
    const { unmount } = render(<TaskCardAssistantPill task={baseTask({ tags: ["lead:a1"] })} />);
    expect(screen.getByRole("img", { name: "Assistant: a1" })).toBeInTheDocument();
    unmount();
    render(<TaskCardAssistantPill task={baseTask({ tags: ["lead:a1"], claimedBy: "a1" })} />);
    expect(screen.getByRole("img", { name: "Assistant: a1, claimed" })).toBeInTheDocument();
  });

  // @covers FR-01.01
  it("when another assistant created the claimed task, the accessible name says so", () => {
    chart({ writer: { name: "Content writer" }, planner: { name: "Content planner" } });
    render(<TaskCardAssistantPill task={baseTask({ claimedBy: "writer", tags: ["lead:planner"] })} />);
    expect(
      screen.getByRole("img", { name: "Assistant: Content writer, claimed, created by Content planner" }),
    ).toBeInTheDocument();
  });

  // @covers FR-01.01
  it("an assistant-created task keeps its pill after the claim is released and the task is done", () => {
    render(<TaskCardAssistantPill task={baseTask({ state: "done", tags: ["lead:content-publisher"] })} />);
    expect(screen.getByTestId(PILL)).toHaveTextContent("content-publisher");
  });

  // @covers FR-01.01
  it("renders an untrusted id as plain text (no markup injection)", () => {
    render(<TaskCardAssistantPill task={baseTask({ tags: ["lead:<img src=x onerror=alert(1)>"] })} />);
    const pill = screen.getByTestId(PILL);
    expect(pill).toHaveTextContent("<img src=x onerror=alert(1)>");
    expect(pill.querySelector("img")).toBeNull();
  });
});

describe("AssistantPill — the shared purple look, two tones (AS-3)", () => {
  // @covers FR-01.01
  it("the dark tone uses the dark-glass token pair", () => {
    render(<AssistantPill name="Content planner" label="Assistant: Content planner" tone="dark" />);
    const pill = screen.getByRole("img", { name: "Assistant: Content planner" });
    expect(pill).toHaveAttribute("data-tone", "dark");
    expect(pill.className).toContain("bg-[var(--assistant-dark)]");
    expect(pill.className).toContain("text-[var(--assistant-on-dark)]");
  });

  // @covers FR-01.01
  it("the robot glyph is decorative; the pill itself carries the accessible name", () => {
    const { container } = render(<AssistantPill name="x" label="Assistant: x" />);
    expect(container.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
    expect(screen.getByRole("img")).toHaveAttribute("title", "Assistant: x");
  });
});
