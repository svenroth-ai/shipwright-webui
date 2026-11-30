/*
 * LeadCard.test.tsx — iterate spec AC-2/AC-3/AC-4/AC-5 component tests:
 * fixed five-block order (via `data-block`, never a snapshot), the
 * not-measured contract, the usage-fills-consumed-spend-and-runs behavior
 * with a non-7 `windowDays` fixture, and the disabled pause switch issuing
 * no network request. FR-04.30's consumed-spend-label + gap-disclosure AC
 * tests live in the sibling LeadCard.usage-consumed.test.tsx.
 */
import type { ReactNode } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, it, expect, vi, afterEach } from "vitest";

import { LeadCard } from "./LeadCard";
import type { LeadRosterEntry } from "../../lib/orgApi";

function makeWrapper() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
  };
}

const UNMEASURED_LEAD: LeadRosterEntry = {
  leadId: "acme-lead",
  domain: "acme",
  name: "Acme Lead",
  reportsTo: null,
  skill: "acme-lead",
  stage: "watches",
  status: "active",
  role: { measured: false },
  now: { state: "not-measured" },
  cadence: { measured: false },
  usage: { leadId: "acme-lead", measured: false },
  register: { leadId: "acme-lead", status: "clear" },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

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

describe("LeadCard — staleness (FR-04.06, iterate-2026-09-06-org-lead-staleness-register)", () => {
  it("AC-1: a stale last run reads 'Overdue', never 'Resting', and the header badge also reads 'overdue'", () => {
    const Wrapper = makeWrapper();
    const lead: LeadRosterEntry = {
      ...UNMEASURED_LEAD,
      now: {
        state: "resting",
        lastRun: {
          measured: true,
          lastRunAt: new Date(Date.now() - 5 * 60_000).toISOString(),
          staleness: "stale",
        },
      },
    };
    render(
      <Wrapper>
        <LeadCard lead={lead} />
      </Wrapper>,
    );
    const nowLine = screen.getByTestId("lead-now-resting");
    expect(nowLine).toHaveTextContent(/Overdue/);
    expect(nowLine.textContent).not.toContain("Resting");
    expect(screen.getByTestId("lead-status-badge")).toHaveTextContent("overdue");
  });

  it("AC-2: an unresolved cadence names the reason in words and never reads as fresh", () => {
    const Wrapper = makeWrapper();
    const lead: LeadRosterEntry = {
      ...UNMEASURED_LEAD,
      now: {
        state: "resting",
        lastRun: {
          measured: true,
          lastRunAt: new Date(Date.now() - 5 * 60_000).toISOString(),
          staleness: "unknown",
          cadenceUnresolvedReason: "invalid_cron",
        },
      },
    };
    render(
      <Wrapper>
        <LeadCard lead={lead} />
      </Wrapper>,
    );
    const nowLine = screen.getByTestId("lead-now-resting");
    expect(nowLine).toHaveTextContent(/cadence schedule invalid/);
    expect(nowLine.textContent).not.toContain("Resting —");
    // The header badge must not fabricate "overdue" for an unresolved cadence.
    expect(screen.getByTestId("lead-status-badge")).toHaveTextContent("resting");
  });

  // @covers FR-01.71
  it("an event-woken assistant reads 'woken by an event, not a schedule' (WU B1 — not_scheduled is the ordinary no-cadence case, never an error)", () => {
    const Wrapper = makeWrapper();
    const lead: LeadRosterEntry = {
      ...UNMEASURED_LEAD,
      now: {
        state: "resting",
        lastRun: {
          measured: true,
          lastRunAt: new Date(Date.now() - 5 * 60_000).toISOString(),
          staleness: "unknown",
          cadenceUnresolvedReason: "not_scheduled",
        },
      },
    };
    render(
      <Wrapper>
        <LeadCard lead={lead} />
      </Wrapper>,
    );
    const nowLine = screen.getByTestId("lead-now-resting");
    expect(nowLine).toHaveTextContent(/woken by an event, not a schedule/);
    expect(nowLine.textContent).not.toContain("unreadable");
  });

  it("staleness 'unknown' with NO cadenceUnresolvedReason still reads as unresolved, never as fresh (external-review fix — this arm is reachable and was previously undocumented)", () => {
    const Wrapper = makeWrapper();
    const lead: LeadRosterEntry = {
      ...UNMEASURED_LEAD,
      now: {
        state: "resting",
        lastRun: {
          measured: true,
          lastRunAt: new Date(Date.now() - 5 * 60_000).toISOString(),
          staleness: "unknown",
        },
      },
    };
    render(
      <Wrapper>
        <LeadCard lead={lead} />
      </Wrapper>,
    );
    const nowLine = screen.getByTestId("lead-now-resting");
    expect(nowLine).toHaveAttribute("data-staleness", "unknown");
    expect(nowLine).toHaveTextContent(/cadence unresolved/);
    expect(nowLine.textContent).not.toContain("Resting —");
  });

  it("a fresh last run still reads 'Resting — Last active …' (no behavior change)", () => {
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
    expect(screen.getByTestId("lead-now-resting")).toHaveTextContent(/Resting — Last active/);
    expect(screen.getByTestId("lead-status-badge")).toHaveTextContent("resting");
  });
});

describe("LeadCard — usage fills consumed spend and runs (AC-4)", () => {
  it("derives the label from windowDays and never hardcodes 7", () => {
    const Wrapper = makeWrapper();
    const lead: LeadRosterEntry = {
      ...UNMEASURED_LEAD,
      usage: {
        leadId: "acme-lead",
        measured: true,
        costUsd: 42.75,
        runCount: 9,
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
    expect(stats.textContent).toContain("30-day USD consumed");
    expect(stats.textContent).not.toContain("7-day USD consumed");
    expect(stats.textContent).toContain("$42.75");
    expect(stats.textContent).toContain("9");
  });
});

// FR-04.30 display-half AC tests (consumed-spend label, subagent-spend-gap
// note, unpricedCallsTotal, no-data/partial/complete states) live in the
// sibling LeadCard.usage-consumed.test.tsx — split out to keep this file
// under the 300-line convention.

describe("LeadCard — disabled pause switch (AC-5)", () => {
  it("renders disabled with a stated reason and issues no network request on click", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    const Wrapper = makeWrapper();
    render(
      <Wrapper>
        <LeadCard lead={UNMEASURED_LEAD} />
      </Wrapper>,
    );
    const pauseSwitch = screen.getByTestId("lead-pause-switch");
    expect(pauseSwitch).toBeDisabled();
    expect(pauseSwitch).toHaveAttribute("title", "Pause — no route exists yet");
    fireEvent.click(pauseSwitch);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
