/*
 * assistantOwner — whose session a board card belongs to (AS-3, campaign
 * assistant-sessions unit 1). Pure function over fields the task already has.
 */
import { describe, it, expect } from "vitest";

import { assistantDisplayName, assistantOwner } from "./assistantOwner";
import type { ExternalTask } from "./externalApi";

type Fields = Pick<ExternalTask, "claimedBy" | "claimedAt" | "tags" | "leadHandoff">;
const handoff = (leadId: string): ExternalTask["leadHandoff"] => ({
  leadId,
  status: "completed",
  beatsUsed: 1,
  summary: "done",
});

describe("assistantOwner (AS-3)", () => {
  it("uses explicit Board assignment and never treats a legacy domain as a claim", () => {
    const board = {state:"draft" as const, domain:"editor", assistantAssignmentId:"9ae6aa33-82cf-4c2e-bc02-f3881146c318"};
    expect(assistantOwner({state:"draft",domain:"editor"})).toBeNull();
    expect(assistantOwner(board)).toMatchObject({id:"editor",source:"assignment"});
    expect(assistantOwner({...board,claimedBy:"reviewer"})).toMatchObject({id:"reviewer",source:"claim"});
    expect(assistantOwner({...board,runtime:"codex"})).toBeNull();
  });

  // @covers FR-01.01
  it("an operator task (no claim, no lead: tag, no handoff) belongs to no assistant", () => {
    expect(assistantOwner({})).toBeNull();
    expect(assistantOwner({ tags: ["urgent", "lead-wait:po", "lead-dedup:k1"] })).toBeNull();
  });

  // @covers FR-01.01
  it("a task an assistant created belongs to it (the lead: origin tag is the creator record)", () => {
    expect(assistantOwner({ tags: ["lead:content-planner"] })).toEqual({
      id: "content-planner",
      source: "origin",
      claimedAt: null,
      createdBy: null,
    });
  });

  // @covers FR-01.01
  it("a claimed task belongs to the claim holder, who runs the session, and keeps the claim time", () => {
    const owner = assistantOwner({
      claimedBy: "content-writer",
      claimedAt: "2026-11-29T10:00:00Z",
      tags: ["lead:content-planner"],
    });
    expect(owner).toEqual({
      id: "content-writer",
      source: "claim",
      claimedAt: "2026-11-29T10:00:00Z",
      createdBy: "content-planner",
    });
  });

  // @covers FR-01.01
  it("createdBy stays null when the creator and the claim holder are the same assistant", () => {
    expect(assistantOwner({ claimedBy: "a1", tags: ["lead:a1"] })?.createdBy).toBeNull();
  });

  // @covers FR-01.01
  it("leadHandoff alone is not an owner source (no producer writes it; lifecycle undefined)", () => {
    expect(assistantOwner({ leadHandoff: handoff("content-publisher") } as Fields)).toBeNull();
  });

  // @covers FR-01.01
  it("blank or malformed values never make an owner and never throw", () => {
    expect(assistantOwner({ claimedBy: "   ", tags: ["lead:"] })).toBeNull();
    expect(assistantOwner({ claimedBy: 42 } as unknown as Fields)).toBeNull();
    expect(assistantOwner({ tags: null } as unknown as Fields)).toBeNull();
  });

  // @covers FR-01.01
  it("claimedAt is dropped when the owner did not come from a claim", () => {
    expect(assistantOwner({ claimedAt: "2026-11-29T10:00:00Z", tags: ["lead:x"] })?.claimedAt).toBeNull();
  });
});

describe("assistantDisplayName (AS-3)", () => {
  const leads = { "content-planner": { name: "Content planner" }, blank: { name: "  " } };

  // @covers FR-01.01
  it("shows the org chart's name for a known assistant", () => {
    expect(assistantDisplayName("content-planner", leads)).toBe("Content planner");
  });

  // @covers FR-01.01
  it("falls back to the id when the chart is not loaded, the id is unknown, or the name is blank", () => {
    expect(assistantDisplayName("content-planner", undefined)).toBe("content-planner");
    expect(assistantDisplayName("ghost", leads)).toBe("ghost");
    expect(assistantDisplayName("blank", leads)).toBe("blank");
  });

  // @covers FR-01.01
  it("never resolves an untrusted id to an Object.prototype member", () => {
    expect(assistantDisplayName("constructor", leads)).toBe("constructor");
    expect(assistantDisplayName("__proto__", leads)).toBe("__proto__");
    expect(assistantDisplayName("toString", {})).toBe("toString");
  });
});
