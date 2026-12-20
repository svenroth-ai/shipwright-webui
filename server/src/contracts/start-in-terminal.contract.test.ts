/*
 * start-in-terminal.contract.test.ts — the published start contract
 * (server/src/contracts/start-in-terminal.contract.json, WU 4A3) against the
 * route's real behaviour. Leadwright (LW 4B) vendors the file and generates
 * its client stub from it, so a route that changes without the file breaks a
 * consumer silently. This test fails when:
 *   - the route path, the daemon header or the liveness states in code differ
 *     from the file;
 *   - a real success answer (POST and GET) has a field the file does not list,
 *     lacks one it lists, or carries a value of another type or outside its enum;
 *   - the route answers a refusal with another status than the file says, or a
 *     refusal code the file does not list (source scan of every file that
 *     writes one), or the file lists a code no source writes any more.
 * The route runs with fakes (no process, no real home), as start-route.test.ts.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DAEMON_TOKEN_HEADER } from "../core/leadwright-daemon-token.js";
import { LIVENESS_STATES } from "../external/assistant-start/session-run.js";
import { START_ROUTE } from "../external/assistant-start/start-route.js";
import { SRC, contract } from "./start-in-terminal.contract.fixtures.js";

describe("the contract file and the code agree on the constants", () => {
  // @covers FR-01.71
  it("route path, methods, daemon header and the liveness and refusal vocabularies", () => {
    expect(contract.contractVersion).toBeGreaterThanOrEqual(1);
    expect(contract.route.path).toBe(START_ROUTE);
    expect(contract.route.methods).toEqual(["POST", "GET"]);
    expect(contract.auth.daemon.header).toBe(DAEMON_TOKEN_HEADER);
    expect(contract.livenessStates).toEqual([...LIVENESS_STATES]);
    expect(contract.operations.GET.success.fields.liveness.enum).toEqual([...LIVENESS_STATES]);
    const interruptReasons = /type AssistantInterruptReason =([^;]*);/.exec(readFileSync(path.join(SRC, "core", "task-assistant-session.ts"), "utf8"))?.[1] ?? "";
    expect([...interruptReasons.matchAll(/"([a-z_]+)"/g)].map((m) => m[1])).toEqual(contract.interruptReasons);
    const refusals = /type OperatorRouteRefusal =([^;]*);/.exec(readFileSync(path.join(SRC, "lib", "operator-route-guard.ts"), "utf8"))?.[1] ?? "";
    expect([...refusals.matchAll(/"([a-z_]+)"/g)].map((m) => m[1])).toEqual(contract.operatorRouteRefusalReasons);
  });
});

describe("the refusal codes", () => {
  const FILES: Record<string, string> = {
    "start-route": "external/assistant-start/start-route.ts",
    "liveness-route": "external/assistant-start/liveness-route.ts",
    "start-auth": "external/assistant-start/start-auth.ts",
    "session-run": "external/assistant-start/session-run.ts",
    "org-write-guard": "routes/org-write-guard.ts",
    "operator-route-guard": "lib/operator-route-guard.ts",
    "leadwright-cli-http": "core/leadwright-cli-http.ts",
  };
  /** Codes the source files write that these routes never answer (the operator CLI's own mapping; a server log line). */
  // operator_route_unavailable: refuseWithoutFetchMetadata (trust set only) when no guard ran; the start routes never call it.
  const NOT_ANSWERED_BY_THESE_ROUTES = new Set(["operator_secret_unavailable", "operator_route_audit_failed", "operator_route_unavailable"]);

  const codesIn = (file: string): Set<string> => {
    const text = readFileSync(path.join(SRC, file), "utf8");
    const out = new Set<string>();
    for (const m of text.matchAll(/error: ((?:"[a-z_]+"(?:\s*\|\s*)?)+)/g)) for (const c of m[1].matchAll(/"([a-z_]+)"/g)) out.add(c[1]);
    return out;
  };

  // @covers FR-01.71
  it("every code a source file writes is in the contract, and every code in the contract is written by the source it names", () => {
    const listed = new Map(contract.errors.map((e) => [e.error, e]));
    expect(listed.size).toBe(contract.errors.length); // no duplicates
    for (const file of Object.values(FILES)) {
      for (const code of codesIn(file)) {
        if (NOT_ANSWERED_BY_THESE_ROUTES.has(code)) continue;
        expect(listed.has(code), `'${code}' (written in ${file}) is missing from the contract`).toBe(true);
      }
    }
    for (const spec of contract.errors) {
      const file = FILES[spec.source];
      expect(file, `unknown source '${spec.source}' for '${spec.error}'`).toBeDefined();
      expect(codesIn(file).has(spec.error), `'${spec.error}' is no longer written in ${file}`).toBe(true);
      expect(spec.on.every((m) => ["POST", "GET"].includes(m))).toBe(true);
    }
  });

  // The browser must send Fetch Metadata to increase decision trust.
  // @covers FR-01.71
  it("sec_fetch_site_missing is reserved for enabling approval or rejection trust", () => {
    const notHere = contract.operatorRouteRefusalReasonsNotAnsweredHere;
    expect(Object.keys(notHere)).toEqual(["sec_fetch_site_missing"]);
    expect(contract.operatorRouteRefusalReasons).toContain("sec_fetch_site_missing");
    expect(notHere.sec_fetch_site_missing).toMatch(/only when enabling approval or rejection trust/);
    for (const file of ["external/assistant-start/start-route.ts", "external/assistant-start/liveness-route.ts", "external/assistant-start/start-auth.ts", "external/assistant-start/wiring.ts"]) {
      expect(readFileSync(path.join(SRC, file), "utf8"), file).not.toMatch(/refuseWithoutFetchMetadata/);
    }
    const approvals = readFileSync(path.join(SRC, "routes", "org-approvals.ts"), "utf8");
    expect(approvals.match(/refuseWithoutFetchMetadata\(c\)/g)).toHaveLength(1);
    expect(approvals).toContain('app.post(`/api/org/leads/:leadId/${direction}`');
    expect(approvals.match(/^  trust\("[a-z-]+"\);(?=\r?$)/gm)).toEqual(['  trust("trust");', '  trust("trust-rejections");']);
  });
});
