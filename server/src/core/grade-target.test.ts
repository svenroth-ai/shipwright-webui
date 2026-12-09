/*
 * grade-target — target validation + plugin resolution (A09b, FR-01.53).
 *
 * RED on pre-A09b main (the module does not exist), green after. Covers the
 * io-boundary shape/existence gate (an injection boundary — reject bad input
 * with an honest error, never a crash) and the versioned-cache plugin
 * resolution over injected fs seams (no real cache touched).
 */

import { describe, it, expect } from "vitest";
import path from "node:path";

import {
  looksRemote,
  normalizeGradeTarget,
  validateGradeTarget,
  resolveGradeScript,
  resolveComplianceRoot,
  ENV_COMPLIANCE_ROOT,
} from "./grade-target.js";

const yes = () => true;
const no = () => false;

describe("looksRemote — server re-derives remote-ness (never trusts the client)", () => {
  it.each([
    ["https://github.com/acme/checkout", true],
    ["http://gitlab.example.com/g/r", true],
    ["github.com/acme/checkout", true],
    ["www.github.com/acme/checkout", true],
    ["git@github.com:acme/checkout.git", true],
    ["ssh://git@host/acme/repo", true],
    ["C:\\work\\api-server", false],
    ["/home/me/repo", false],
    ["./relative/path", false],
  ])("%s → %s", (target, expected) => {
    expect(looksRemote(target)).toBe(expected);
  });
});

describe("validateGradeTarget — honest rejection at the io boundary", () => {
  // @covers FR-01.51
  it("rejects a non-string / empty / whitespace target", () => {
    expect(validateGradeTarget(undefined, yes).ok).toBe(false);
    expect(validateGradeTarget(42, yes).ok).toBe(false);
    expect(validateGradeTarget("", yes).ok).toBe(false);
    expect(validateGradeTarget("   ", yes).ok).toBe(false);
  });

  // @covers FR-01.51
  it("rejects an over-long target and a NUL byte", () => {
    expect(validateGradeTarget("x".repeat(401), yes).ok).toBe(false);
    expect(validateGradeTarget("C:/repo\0/evil", yes).ok).toBe(false);
  });

  // @covers FR-01.51
  it("accepts a plausible remote URL, rejects an implausible one", () => {
    expect(validateGradeTarget("https://github.com/acme/checkout", no)).toMatchObject({
      ok: true,
      kind: "remote",
    });
    expect(validateGradeTarget("git@github.com:acme/checkout.git", no)).toMatchObject({
      ok: true,
      kind: "remote",
    });
    // A scheme with no owner/repo path is not a plausible repo URL.
    const bad = validateGradeTarget("https://github.com", no);
    expect(bad.ok).toBe(false);
    expect(bad.reason).toMatch(/repository URL/i);
  });

  // @covers FR-01.51
  it("accepts a local path only when it resolves to a real directory", () => {
    expect(validateGradeTarget("C:/work/api-server", yes)).toMatchObject({
      ok: true,
      kind: "local",
    });
    const missing = validateGradeTarget("C:/work/api-server", no);
    expect(missing.ok).toBe(false);
    expect(missing.reason).toMatch(/doesn't exist/i);
  });

  // @covers FR-01.51
  it("SSRF allowlist: ONLY public GitHub/GitLab/Bitbucket hosts pass", () => {
    for (const url of [
      "https://github.com/acme/checkout",
      "https://gitlab.com/g/r",
      "https://bitbucket.org/o/r",
      "https://www.github.com/acme/checkout", // www. normalized
      "https://github.com./acme/checkout", // trailing FQDN dot normalized
      "git@github.com:acme/checkout.git",
      "ssh://git@gitlab.com/g/r",
    ]) {
      expect(validateGradeTarget(url, no).ok, `${url} must be allowed`).toBe(true);
    }
  });

  // @covers FR-01.51
  it("SSRF allowlist: rejects loopback/private/internal hosts AND every IP-literal encoding", () => {
    for (const url of [
      "https://169.254.169.254/a/b", // cloud metadata endpoint (link-local)
      "https://127.0.0.1/a/b",
      "http://localhost/a/b",
      "https://10.0.0.5/a/b",
      "https://192.168.1.9/a/b",
      "https://172.16.0.1/a/b",
      "git://100.64.0.1/a/b", // CGNAT (also a scheme the plugin refuses)
      "ssh://git@internal-host:22/a/b", // a private DNS name — NOT on the allowlist
      "http://2130706433/a/b", // integer-encoded 127.0.0.1
      "http://127.1/a/b", // short-form loopback
      "http://0x7f.0.0.1/a/b", // hex-octet loopback
      "https://[::ffff:127.0.0.1]/a/b", // IPv4-mapped IPv6 loopback
      "https://github.com.evil.com/a/b", // lookalike suffix — exact match only
      "https://github.com@169.254.169.254/a/b", // host-confusion (also credential-rejected)
    ]) {
      const r = validateGradeTarget(url, no);
      expect(r.ok, `${url} must be rejected`).toBe(false);
      expect(r.reason).toMatch(/public GitHub|credential/i);
    }
  });

  // @covers FR-01.51
  it("rejects credentials embedded in an http(s) URL (never echo a secret back)", () => {
    const r = validateGradeTarget("https://user:pass@github.com/acme/checkout", no);
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/credential/i);
    // The legitimate git@ SSH form (no scheme) is untouched.
    expect(validateGradeTarget("git@github.com:acme/checkout.git", no).ok).toBe(true);
  });

  // @covers FR-01.51
  it("accepts exactly the written-out forms the plugin fetches: https://, ssh://git@, git@host:", () => {
    for (const url of [
      "https://github.com/acme/checkout",
      "ssh://git@github.com/acme/checkout",
      "git@github.com:acme/checkout.git",
    ]) {
      expect(validateGradeTarget(url, no)).toMatchObject({ ok: true, kind: "remote" });
    }
  });

  // @covers FR-01.51
  it("rejects the scheme-less host shorthand with an error that names the full form", () => {
    for (const url of ["github.com/acme/checkout", "www.github.com/acme/checkout", "gitlab.com/g/r"]) {
      const r = validateGradeTarget(url, yes); // even if a same-named folder existed, it is a remote shape
      expect(r.ok, url).toBe(false);
      expect(r.reason, url).toMatch(/https:\/\/github\.com\/owner\/repo/);
      expect(r.reason, url).toMatch(/written in full/i);
    }
  });

  // @covers FR-01.51
  it("rejects ssh:// without the git@ user (the plugin only fetches ssh://git@host/...)", () => {
    for (const url of [
      "ssh://github.com/acme/checkout",
      "ssh://alice@github.com/acme/checkout",
      "ssh://git@evil.com@github.com/acme/checkout", // a second @ in the authority: the plugin refuses it
    ]) {
      const r = validateGradeTarget(url, no);
      expect(r.ok, url).toBe(false);
      expect(r.reason, url).toMatch(/ssh:\/\/git@/);
    }
  });

  // @covers FR-01.51
  it("rejects http:// and git:// on an allowed host (the plugin only fetches https and ssh)", () => {
    for (const url of ["http://github.com/acme/checkout", "git://github.com/acme/checkout"]) {
      const r = validateGradeTarget(url, no);
      expect(r.ok, url).toBe(false);
      expect(r.reason, url).toMatch(/https:\/\//);
    }
  });

  // @covers FR-01.51
  it("a shell-metachar local path is NOT special-cased — it is just a non-existent dir", () => {
    // shell:false means metachars can't inject; here the honest failure is
    // simply "that folder doesn't exist" (statDir false), never a crash.
    const r = validateGradeTarget("C:/repo; rm -rf /", no);
    expect(r.ok).toBe(false);
  });
});

describe("resolveGradeScript / resolveComplianceRoot — versioned cache layout", () => {
  const homeDir = path.join("/home", "u");
  // <cacheRoot>/shipwright-grade/<version>/scripts/tools/grade.py — built with
  // path.join so keys match the code's platform separator (Windows `\`).
  const cache = path.join(homeDir, ".claude", "plugins", "cache", "shipwright");
  const gradeRoot = path.join(cache, "shipwright-grade");
  const compRoot = path.join(cache, "shipwright-compliance");
  const readdirFn = (p: string): string[] => {
    if (p === gradeRoot) return ["0.9.0", "0.29.1", "README.md"];
    if (p === compRoot) return ["0.2.2"];
    throw new Error(`unexpected readdir ${p}`);
  };
  const gradeScript = path.join(gradeRoot, "0.29.1", "scripts", "tools", "grade.py");
  const complianceRoot = path.join(compRoot, "0.2.2");
  const complianceFile = path.join(complianceRoot, "scripts", "lib", "control_grade.py");
  const existsFn = (p: string): boolean => p === gradeScript || p === complianceFile;

  // @covers FR-01.51
  it("resolves the HIGHEST semver dir that actually carries grade.py", () => {
    // 0.29.1 > 0.9.0 numerically (not lexically) — the compare must be semver-ish.
    expect(resolveGradeScript({ homeDir, existsFn, readdirFn })).toBe(gradeScript);
  });

  // @covers FR-01.51
  it("resolves the compliance PLUGIN ROOT (three dirs up from control_grade.py)", () => {
    expect(resolveComplianceRoot({ homeDir, existsFn, readdirFn })).toBe(complianceRoot);
  });

  // @covers FR-01.51
  it("returns null when the plugin dir is absent", () => {
    expect(
      resolveGradeScript({ homeDir, existsFn: no, readdirFn: () => [] }),
    ).toBeNull();
    expect(
      resolveComplianceRoot({ homeDir, existsFn: no, readdirFn: () => [] }),
    ).toBeNull();
  });

  // @covers FR-01.51
  it("honours an explicit scriptOverride only when the file exists", () => {
    expect(resolveGradeScript({ scriptOverride: "/x/grade.py", existsFn: yes })).toBe("/x/grade.py");
    expect(resolveGradeScript({ scriptOverride: "/x/grade.py", existsFn: no })).toBeNull();
  });

  // @covers FR-01.51
  it("exports the env var grade.py's engine_bridge reads", () => {
    expect(ENV_COMPLIANCE_ROOT).toBe("SHIPWRIGHT_GRADE_COMPLIANCE_ROOT");
  });
});

describe("quoted targets — one matching pair of surrounding quotes is stripped", () => {
  // @covers FR-01.51
  it("normalizeGradeTarget strips whitespace and exactly one matching pair", () => {
    expect(normalizeGradeTarget('"C:\\x\\y"')).toBe("C:\\x\\y");
    expect(normalizeGradeTarget("'C:\\x\\y'")).toBe("C:\\x\\y");
    expect(normalizeGradeTarget('  "  C:\\x\\y  "  ')).toBe("C:\\x\\y");
    expect(normalizeGradeTarget('"https://github.com/acme/checkout"')).toBe("https://github.com/acme/checkout");
    // An apostrophe inside a double-quoted path is part of the path.
    expect(normalizeGradeTarget('"C:\\it\'s here"')).toBe("C:\\it's here");
  });

  // @covers FR-01.51
  it("a quoted local path and a quoted address are accepted as the same target", () => {
    const seen: string[] = [];
    const stat = (p: string) => (seen.push(p), true);
    expect(validateGradeTarget('"C:\\x\\y"', stat)).toMatchObject({ ok: true, kind: "local" });
    expect(validateGradeTarget("'C:\\x\\y'", stat)).toMatchObject({ ok: true, kind: "local" });
    expect(seen).toEqual(["C:\\x\\y", "C:\\x\\y"]);
    expect(validateGradeTarget('"https://github.com/acme/checkout"', no)).toMatchObject({ ok: true, kind: "remote" });
    expect(validateGradeTarget("  'git@github.com:acme/checkout.git' ", no)).toMatchObject({ ok: true, kind: "remote" });
  });

  // @covers FR-01.51
  it("unmatched, mixed, doubled or embedded quotes are left in place and stay rejected", () => {
    for (const t of ['"C:\\x\\y', 'C:\\x\\y"', `"C:\\x\\y'`, '""C:\\x\\y""', `"'C:\\x\\y'"`, 'C:\\x"y\\z', '"C:\\x"y"']) {
      expect(normalizeGradeTarget(t), t).toBe(t.trim());
      expect(validateGradeTarget(t, (p) => !/["']/.test(p)).ok, t).toBe(false);
    }
    expect(validateGradeTarget('"https://github.com/acme/checkout', no).ok).toBe(false);
    // An empty quoted pair is "no repo", not a folder named "".
    expect(validateGradeTarget('""', yes).ok).toBe(false);
  });
});
