/*
 * legacy-write-freeze.test.ts — the frozen-target matcher (assistant-sessions
 * WU B2): every spelling of a legacy Leadwright file is frozen, the shared
 * organization documents are not.
 */
import { describe, expect, it } from "vitest";

import { isFrozenLegacyTarget } from "./legacy-write-freeze.js";

describe("isFrozenLegacyTarget", () => {
  // @covers FR-01.70
  it.each([
    "org-chart.json",
    "daemon-config.json",
    "leadwright.json",
    "acme-lead/charter.md",
    "acme-lead\\charter.md",
    "acme-lead/./charter.md",
    "ACME-LEAD/CHARTER.MD",
    "./org-chart.json",
    "x/../org-chart.json",
    "acme-lead/charter.md/",
    "acme-lead/charter.md/.",
    "acme-lead\\charter.md\\",
    "org-chart.json/",
  ])("freezes %s", (relpath) => {
    expect(isFrozenLegacyTarget(relpath)).toBe(true);
  });

  // @covers FR-01.71
  it.each(["decision_log.md", "decisions-proposed.md", "acme-lead/learnings.md", "acme-lead/charter.md.bak", "notes/org-chart.json.md"])(
    "leaves %s writable",
    (relpath) => {
      expect(isFrozenLegacyTarget(relpath)).toBe(false);
    },
  );
});
