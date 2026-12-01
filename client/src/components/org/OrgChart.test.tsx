/*
 * OrgChart.test.tsx — "Who steers whom" (assistant-sessions WU 14A, AS-8,
 * AS-18): the operator on top, a tree from reports_to / manages, every node
 * one link to its page with name, stage, state and one line; an inactive
 * assistant grey and dashed; its subscribers say they wake on an inactive
 * assistant.
 */
import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";

import { OrgChart } from "./OrgChart";
import type { LeadRosterEntry, OrgChartLeadView, OrgChartView } from "../../lib/orgApi";

function lead(id: string, over: Partial<OrgChartLeadView> = {}): OrgChartLeadView {
  return {
    domain: id,
    name: id,
    reports_to: null,
    manages: [],
    skill: id,
    stage: "watches",
    status: "active",
    output: `${id} output`,
    wake: { schedule: "0 * * * *", event: null, from: null },
    ...over,
  };
}

function roster(id: string, now: LeadRosterEntry["now"], cadence: LeadRosterEntry["cadence"] = { measured: false }): LeadRosterEntry {
  return {
    leadId: id, domain: id, name: id, reportsTo: null, skill: id, stage: "watches", status: "active",
    role: { measured: false }, now, cadence, usage: { leadId: id, measured: false }, register: { leadId: id, status: "clear" },
  };
}

const CHART: OrgChartView = {
  version: 1,
  po: "you",
  leads: {
    planner: lead("planner", { name: "Content planner", stage: "proposes", manages: ["writer", "researcher"], output: "Content plan" }),
    writer: lead("writer", { name: "Content writer", reports_to: "planner", stage: "acts", wake: { schedule: null, event: "output_approved", from: "planner" } }),
    researcher: lead("researcher", { name: "Content researcher", reports_to: "planner", status: "inactive", manages: ["summarizer"] }),
    summarizer: lead("summarizer", { name: "Summarizer", reports_to: "researcher", wake: { schedule: null, event: "output_approved", from: "researcher" } }),
    triage: lead("triage", { name: "Triage assistant", wake: { schedule: null, event: "triage_entry", from: null } }),
  },
};

const ROSTER = [
  roster("planner", { state: "resting", lastRun: { measured: false } }, { measured: true, text: "every 1 hr", cron: "0 * * * *" }),
  roster("writer", { state: "running" }),
  roster("triage", { state: "needs-attention", reason: "duplicate-session" }),
];

function renderChart(chart = CHART) {
  return render(
    <MemoryRouter>
      <OrgChart chart={chart} roster={ROSTER} />
    </MemoryRouter>,
  );
}

function node(id: string): HTMLElement {
  const found = screen.getAllByTestId("org-chart-node").find((n) => n.getAttribute("data-assistant") === id);
  if (!found) throw new Error(`no node ${id}`);
  return found;
}

describe("OrgChart (WU 14A, AS-8)", () => {
  // @covers FR-01.71
  it("puts the operator on top and draws the tree from reports_to, every node one link to its page", () => {
    renderChart();
    expect(screen.getByTestId("org-chart-you")).toHaveTextContent("You");
    const tree = screen.getByTestId("org-chart");
    // Top level: the two without a parent, by name; the planner's two below it.
    const top = tree.querySelector(".ax-lvl")!;
    const topIds = [...top.children].map((li) => li.querySelector("a")!.getAttribute("data-assistant"));
    expect(topIds).toEqual(["planner", "triage"]);
    const plannerLi = node("planner").closest("li")!;
    const childIds = [...plannerLi.querySelector("ul")!.children].map((li) => li.querySelector("a")!.getAttribute("data-assistant"));
    expect(childIds).toEqual(["researcher", "writer"]);
    expect(node("summarizer").closest("ul")!.closest("li")!.querySelector("a")).toBe(node("researcher"));
    expect(node("writer")).toHaveAttribute("href", "/org/assistants/writer");
    expect(screen.getAllByTestId("org-chart-node")).toHaveLength(5);
  });

  // @covers FR-01.71
  it("shows name, stage, state and one line on each node", () => {
    renderChart();
    const planner = within(node("planner"));
    expect(planner.getByText("Content planner")).toBeTruthy();
    expect(planner.getByTestId("org-chart-node-stage")).toHaveTextContent("proposes");
    expect(planner.getByTestId("org-chart-node-state")).toHaveTextContent("resting");
    expect(planner.getByTestId("org-chart-node-line")).toHaveTextContent("Wakes every 1 hr");
    expect(within(node("writer")).getByTestId("org-chart-node-state")).toHaveTextContent("working");
    expect(within(node("writer")).getByTestId("org-chart-node-line")).toHaveTextContent("Wakes on: Content plan approved — Content planner");
    expect(within(node("triage")).getByTestId("org-chart-node-state")).toHaveTextContent("needs attention");
    expect(within(node("triage")).getByTestId("org-chart-node-line")).toHaveTextContent("Wakes on: triage entry");
  });

  // @covers FR-01.71
  it("draws an inactive assistant grey and dashed, and its subscribers say they wake on an inactive assistant", () => {
    renderChart();
    const researcher = node("researcher");
    expect(researcher.className).toContain("is-off");
    expect(researcher).toHaveAttribute("data-status", "inactive");
    expect(within(researcher).getByTestId("org-chart-node-state")).toHaveTextContent("inactive");
    expect(within(researcher).getByTestId("org-chart-node-line")).toHaveTextContent("Inactive · wakes on nothing");
    expect(within(node("summarizer")).getByTestId("org-chart-node-line")).toHaveTextContent("Wakes on an inactive assistant");
    expect(node("writer").className).not.toContain("is-off");
  });

  // @covers FR-01.71
  it("keeps every assistant of a damaged reporting loop on the chart, each once", () => {
    const loop: OrgChartView = {
      version: 1, po: "you",
      leads: { a: lead("a", { reports_to: "b", manages: ["b"] }), b: lead("b", { reports_to: "a", manages: ["a"] }) },
    };
    renderChart(loop);
    expect(screen.getAllByTestId("org-chart-node").map((n) => n.getAttribute("data-assistant")).sort()).toEqual(["a", "b"]);
  });

  // @covers FR-01.71
  it("warns when the assistant it wakes on is not on the chart (archived)", () => {
    renderChart({ version: 1, po: "you", leads: { w: lead("w", { wake: { schedule: null, event: "output_approved", from: "gone" } }) } });
    const line = screen.getByTestId("org-chart-node-line");
    expect(line).toHaveTextContent("Wakes on an assistant that is not on the chart");
    expect(line.className).toContain("is-warn");
  });

  // @covers FR-01.71
  it("never draws a node twice on a damaged manages loop", () => {
    const loop: OrgChartView = {
      version: 1, po: "you",
      leads: { a: lead("a", { manages: ["b"] }), b: lead("b", { reports_to: "a", manages: ["a"] }) },
    };
    renderChart(loop);
    expect(screen.getAllByTestId("org-chart-node").map((n) => n.getAttribute("data-assistant"))).toEqual(["a", "b"]);
  });

  // @covers FR-01.71
  it("shows an empty note instead of an empty tree when the chart has no assistant", () => {
    renderChart({ version: 1, po: "you", leads: {} });
    expect(screen.getByTestId("org-chart-empty")).toBeTruthy();
    expect(screen.getByTestId("org-chart-you")).toBeTruthy();
  });
});
