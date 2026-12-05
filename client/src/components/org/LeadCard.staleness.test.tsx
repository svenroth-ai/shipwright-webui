/*
 * LeadCard.staleness.test.tsx - staleness cases of LeadCard.test (split out to keep each file under 300 lines; pure move).
 */
import { render, screen, fireEvent } from "@testing-library/react";
import { describe, it, expect, vi } from "vitest";
import { LeadCard } from "./LeadCard";
import type { LeadRosterEntry } from "../../lib/orgApi";
import { makeWrapper, UNMEASURED_LEAD } from "./LeadCard.fixtures";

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
