/*
 * leadwright-preflight.test.ts — proves the two vendored preflight schemas
 * (server/src/vendor/leadwright/preflight-{input,result}.schema.json,
 * re-vendored from leadwright origin/main 1eb60d0 in assistant-sessions
 * WU B1) match the hand-typed TS shapes this repo's transport builds
 * against.
 *
 * Same fidelity-test posture as claim-record-lock.test.ts: the vendored
 * JSON is read fresh from disk (not imported as a TS module) and compared
 * against hardcoded expected values pinned to today's copy. A future
 * leadwright change to either schema fails this test until a human
 * re-vendors deliberately and bumps the pin — never a silent drift. The
 * repo-wide drift check (types/leadwright-schema-drift.test.ts) catches an
 * un-re-vendored change automatically when run against a real leadwright
 * checkout; this test still pins the SPECIFIC fields this repo depends on,
 * so a re-vendor forces a deliberate look here.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  PREFLIGHT_INPUT_CONTRACT_VERSION,
  PREFLIGHT_RESULT_CONTRACT_VERSION,
  LEAD_ID_RE,
  PREFLIGHT_INPUT_REQUIRED_FIELDS,
  PREFLIGHT_INPUT_IGNORED_FIELDS,
  PREFLIGHT_RESULT_REQUIRED_FIELDS,
  PREFLIGHT_FINDING_REQUIRED_FIELDS,
} from "./leadwright-preflight.js";
import { LEAD_ID_RE as HELPERS_LEAD_ID_RE } from "../external/org/_helpers.js";

it("this module's LEAD_ID_RE stays textually identical to external/org/_helpers.ts's — one pattern, not two independently-maintained copies", () => {
  expect(LEAD_ID_RE.source).toBe(HELPERS_LEAD_ID_RE.source);
});

const here = dirname(fileURLToPath(import.meta.url));
const vendorDir = join(here, "..", "vendor", "leadwright");

function readVendored(name: string): Record<string, unknown> {
  return JSON.parse(readFileSync(join(vendorDir, name), "utf-8")) as Record<string, unknown>;
}

describe("vendored preflight-input.schema.json — fidelity", () => {
  const schema = readVendored("preflight-input.schema.json");
  const properties = schema.properties as Record<string, { description?: string; required?: string[]; properties?: Record<string, unknown> }>;

  it("pins contractVersion (bump only alongside a deliberate re-copy)", () => {
    expect(schema.contractVersion).toBe(1);
    expect(PREFLIGHT_INPUT_CONTRACT_VERSION).toBe(1);
  });

  // @covers FR-01.71
  it("only daemonConfig is required since LW 0A2", () => {
    expect(schema.required).toEqual(PREFLIGHT_INPUT_REQUIRED_FIELDS);
    expect(PREFLIGHT_INPUT_REQUIRED_FIELDS).toEqual(["daemonConfig"]);
  });

  // @covers FR-01.71
  it("orgChart and charters are accepted but ignored (the legacy wizard still sends them)", () => {
    expect(PREFLIGHT_INPUT_IGNORED_FIELDS).toEqual(["orgChart", "charters"]);
    for (const field of PREFLIGHT_INPUT_IGNORED_FIELDS) {
      expect(properties[field]?.description).toMatch(/^Ignored since unit 0A2/);
    }
  });

  // @covers FR-01.71
  it("the proposal's assistants are the leadwright.json document (validated by the pre-flight, not the shape)", () => {
    expect(properties.assistants?.description).toMatch(/leadwright-state\.schema\.json/);
  });

  // @covers FR-01.71
  it("daemonConfig requires only webuiBaseUrl; orgChartPath survives as an accepted legacy key", () => {
    expect(properties.daemonConfig.required).toEqual(["webuiBaseUrl"]);
    expect(Object.keys(properties.daemonConfig.properties ?? {})).toEqual(
      expect.arrayContaining(["webuiBaseUrl", "leadsRoot", "skillRoots", "orgChartPath"]),
    );
  });
});

describe("vendored preflight-result.schema.json — fidelity", () => {
  const schema = readVendored("preflight-result.schema.json");

  it("pins contractVersion", () => {
    expect(schema.contractVersion).toBe(1);
    expect(PREFLIGHT_RESULT_CONTRACT_VERSION).toBe(1);
  });

  it("top-level required fields are exactly ok + findings", () => {
    expect(schema.required).toEqual(PREFLIGHT_RESULT_REQUIRED_FIELDS);
    expect(PREFLIGHT_RESULT_REQUIRED_FIELDS).toEqual(["ok", "findings"]);
  });

  it("finding item required fields — unverifiable is optional (defaults false)", () => {
    const findings = (schema.properties as { findings: { items: { required: string[] } } }).findings;
    expect(findings.items.required).toEqual(PREFLIGHT_FINDING_REQUIRED_FIELDS);
    expect(PREFLIGHT_FINDING_REQUIRED_FIELDS).toEqual(["key", "layer", "satisfied", "message"]);
  });

  it("layer is the closed MUSS/KANN/advisory vocabulary", () => {
    const findings = (schema.properties as { findings: { items: { properties: { layer: { enum: string[] } } } } })
      .findings;
    expect(findings.items.properties.layer.enum).toEqual(["MUSS", "KANN", "advisory"]);
  });
});
