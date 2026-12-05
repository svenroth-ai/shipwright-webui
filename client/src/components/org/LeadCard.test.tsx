/*
 * LeadCard.test.tsx — iterate spec AC-2/AC-3/AC-4/AC-5 component tests:
 * fixed five-block order (via `data-block`, never a snapshot), the
 * not-measured contract, the usage-fills-consumed-spend-and-runs behavior
 * with a non-7 `windowDays` fixture, and the disabled pause switch issuing
 * no network request. FR-04.30's consumed-spend-label + gap-disclosure AC
 * tests live in the sibling LeadCard.usage-consumed.test.tsx.
 */
import { render, screen } from "@testing-library/react";
import { describe, it, expect } from "vitest";
import { LeadCard } from "./LeadCard";
import type { LeadRosterEntry } from "../../lib/orgApi";
import { makeWrapper, UNMEASURED_LEAD } from "./LeadCard.fixtures";

describe("LeadCard — block order (AC-2)", () => {
  it("renders the five blocks in the fixed order: header, role, now, stats, docs", () => {
    const Wrapper = makeWrapper();
    render(
      <Wrapper>
        <LeadCard lead={UNMEASURED_LEAD} />
      </Wrapper>,
    );
    const card = screen.getByTestId("lead-card");
    const blocks = Array.from(card.querySelectorAll("[data-block]")).map((el) =>
      el.getAttribute("data-block"),
    );
    expect(blocks).toEqual(["header", "role", "now", "stats", "docs"]);
  });
});

describe("LeadCard — stage and active state (assistant-sessions B1 AC1)", () => {
  // @covers FR-01.71
  it("shows each assistant's stage and whether it is active", () => {
    const Wrapper = makeWrapper();
    render(
      <Wrapper>
        <LeadCard lead={{ ...UNMEASURED_LEAD, stage: "proposes", status: "active" }} />
        <LeadCard lead={{ ...UNMEASURED_LEAD, leadId: "writer", reportsTo: "planner", stage: "acts", status: "inactive" }} />
      </Wrapper>,
    );
    const lines = screen.getAllByTestId("lead-stage-status").map((el) => el.textContent);
    expect(lines).toEqual(["Stage: proposes · active", "Stage: acts · inactive"]);
    const parents = screen.getAllByTestId("lead-reports-to").map((el) => el.textContent);
    expect(parents).toEqual(["acme — reports to you", "acme — reports to planner"]);
  });
});

describe("LeadCard — parent name and docs (assistant-sessions WU B2)", () => {
  // @covers FR-01.71
  it("names the parent assistant by its display name, falling back to the id only when the name is unknown", () => {
    const Wrapper = makeWrapper();
    render(
      <Wrapper>
        <LeadCard lead={{ ...UNMEASURED_LEAD, leadId: "writer", reportsTo: "planner" }} reportsToName="The Planner" />
        <LeadCard lead={{ ...UNMEASURED_LEAD, leadId: "editor", reportsTo: "ghost" }} />
      </Wrapper>,
    );
    const parents = screen.getAllByTestId("lead-reports-to").map((el) => el.textContent);
    expect(parents).toEqual(["acme — reports to The Planner", "acme — reports to ghost"]);
  });

  // @covers FR-01.71
  it("offers no charter tile: an assistant has a skill, not a charter", () => {
    const Wrapper = makeWrapper();
    render(
      <Wrapper>
        <LeadCard lead={UNMEASURED_LEAD} />
      </Wrapper>,
    );
    expect(screen.queryByTestId("lead-charter-edit")).toBeNull();
    expect(screen.getByTestId("lead-card-docs").textContent).not.toContain("charter.md");
    expect(screen.getByTestId("lead-learnings-view")).toBeTruthy();
  });
});

describe("LeadCard — not-measured contract (AC-3)", () => {
  it("every unmeasured figure renders the literal text 'not measured', never blank/zero/dash", () => {
    const Wrapper = makeWrapper();
    render(
      <Wrapper>
        <LeadCard lead={UNMEASURED_LEAD} />
      </Wrapper>,
    );
    expect(screen.getByTestId("lead-card-role")).toHaveTextContent("not measured");
    expect(screen.getByTestId("lead-now-unmeasured")).toHaveTextContent("not measured");
    const stats = screen.getByTestId("lead-card-stats");
    // Cadence, Parallel, budget, Projects, Runs — all five figures unmeasured.
    expect(stats.textContent?.match(/not measured/g)).toHaveLength(5);
  });

  it("`parallel` and `projects` stay 'not measured' even with usage data (permanent gap, not a bug)", () => {
    const Wrapper = makeWrapper();
    const lead: LeadRosterEntry = {
      ...UNMEASURED_LEAD,
      usage: {
        leadId: "acme-lead",
        measured: true,
        costUsd: 12.5,
        runCount: 4,
        windowDays: 30,
        asOf: "2026-08-01T00:00:00Z",
      },
    };
    render(
      <Wrapper>
        <LeadCard lead={lead} />
      </Wrapper>,
    );
    const stats = screen.getByTestId("lead-card-stats");
    // Budget + Runs are now measured; Cadence, Parallel, Projects stay unmeasured.
    expect(stats.textContent?.match(/not measured/g)).toHaveLength(3);
  });
});

describe("LeadCard — Now block renders relative time, not an absolute timestamp", () => {
  it("a resting lead with a measured last run reads 'Last active {relative time}', per the spec's Now contract (external-review fix)", () => {
    const Wrapper = makeWrapper();
    const lead: LeadRosterEntry = {
      ...UNMEASURED_LEAD,
      now: {
        state: "resting",
        lastRun: {
          measured: true,
          lastRunAt: new Date(Date.now() - 5 * 60_000).toISOString(),
          staleness: "fresh",
        },
      },
    };
    render(
      <Wrapper>
        <LeadCard lead={lead} />
      </Wrapper>,
    );
    const nowLine = screen.getByTestId("lead-now-resting");
    expect(nowLine).toHaveTextContent(/Last active \d+m ago/);
    // Never an absolute locale timestamp (the bug this test guards against).
    expect(nowLine.textContent).not.toMatch(/\d{1,2}\/\d{1,2}\/\d{2,4}/);
  });
});
