import { describe, expect, it } from "vitest";
import { decisionEntries, decisionReferenceLabel, learningDecisionReference } from "./decisionDisplay";

const time = "2026-12-01T12:00:00Z";
const full = "D78C44D47000000000000000000000001";
const old = "ADR-0007";
const logged = (id: string, fingerprint?: string) => `## ${id} [${time}] assistant\n${fingerprint ? `<!-- proposal: ${fingerprint} -->\n` : ""}\n- rule\n\n`;
const lesson = (id: string) => `- 2026-12-01: Words mentioning decision_log.md ADR-123 → decision_log.md ${id} (learning.key)`;

describe("decision display identities", () => {
  it("uses the authoritative pointer and disambiguates a legacy alias colliding with a new id", () => {
    const log = logged(old, "78c44d47000000000000000000000002") + logged(full);
    const entries = decisionEntries(log).entries;
    expect(entries.map(entry => entry.label)).toEqual(["D78C44D47000000000000000000000002", full]);
    expect(learningDecisionReference(lesson(full))).toBe(full);
    expect(decisionReferenceLabel(lesson(old), log)).toBe(entries[0].label);
    expect(decisionReferenceLabel(lesson(full), log)).toBe(entries[1].label);
  });

  it("keeps full modern identity stable when a legacy fingerprint is exactly equal", () => {
    const log = logged(old, full.slice(1).toLowerCase()) + logged(full);
    const labels = decisionEntries(log).entries.map(entry => entry.label);
    expect(labels[1]).toBe("D78C44D47");
    expect(labels[0]).not.toBe(labels[1]);
    expect(decisionReferenceLabel(lesson(old), log)).toBe(labels[0]);
  });

  it("never treats a mention in free text as the final pointer", () => {
    expect(learningDecisionReference(lesson(full) + " trailing")).toBeUndefined();
    expect(decisionReferenceLabel(lesson(old), undefined)).toBe(old);
  });
});
