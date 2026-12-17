/*
 * FR-01.19 folder tree: gitignored entries are not listed to a REMOTE caller
 * by default. Remote = not a direct loopback connection (core/request-locality.ts):
 * a non-loopback peer, an unknown peer, or a proxied request (proxy headers).
 * `?includeIgnored=1` is the explicit way to ask; a local caller is unchanged.
 *
 * @covers FR-01.02 (folded from FR-01.19)
 */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Hono } from "hono";
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, symlinkSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";

import { createTreeRouter } from "./tree/routes.js";
import { createFileRouter } from "./file/routes.js";
import { __clearGitignoreCacheForTests } from "../core/gitignore-cache.js";
import { __setOwnAddressesForTests } from "../core/request-locality.js";

const LOCAL = { incoming: { socket: { remoteAddress: "127.0.0.1" } } };
const LOCAL_V6 = { incoming: { socket: { remoteAddress: "::1" } } };
const LOCAL_MAPPED = { incoming: { socket: { remoteAddress: "::ffff:127.0.0.1" } } };
const TAILNET = { incoming: { socket: { remoteAddress: "100.101.102.103" } } };
const LAN = { incoming: { socket: { remoteAddress: "192.168.1.20" } } };

type Entries = { entries: Array<{ name: string; ignored: boolean }>; ignoredOmitted?: boolean; ignoredDefault?: boolean };

describe("GET /tree: gitignored entries and remote callers (FR-01.19)", () => {
  let dir: string;
  let app: Hono;
  const url = (q = "") => `/api/external/projects/p/tree${q}`;

  beforeEach(() => {
    __setOwnAddressesForTests(() => new Set(["100.90.80.70"]));
    dir = mkdtempSync(path.join(tmpdir(), "tree-remote-"));
    mkdirSync(path.join(dir, "src"));
    writeFileSync(path.join(dir, "src", "a.ts"), "x");
    writeFileSync(path.join(dir, "README.md"), "# r");
    writeFileSync(path.join(dir, ".env"), "TOKEN=1");
    mkdirSync(path.join(dir, "secrets"));
    writeFileSync(path.join(dir, "secrets", "key.txt"), "k");
    writeFileSync(path.join(dir, ".gitignore"), ".env\nsecrets\n");
    __clearGitignoreCacheForTests();
    app = new Hono();
    app.route("/", createTreeRouter({ getProjectById: (id) => (id === "p" ? { id: "p", name: "p", path: dir } : undefined) }));
  });
  afterEach(() => {
    __setOwnAddressesForTests(null);
    rmSync(dir, { recursive: true, force: true });
  });

  const names = async (r: Response) => ((await r.json()) as Entries).entries.map((e) => e.name);

  // @covers FR-01.02
  it("local callers (127.0.0.1, ::1, ::ffff:127.0.0.1) still get every entry, ignored ones flagged", async () => {
    for (const env of [LOCAL, LOCAL_V6, LOCAL_MAPPED]) {
      const body = (await (await app.request(url(), {}, env)).json()) as Entries;
      expect(body.entries.map((e) => e.name)).toEqual(expect.arrayContaining([".env", "secrets", "src", "README.md"]));
      expect(body.entries.find((e) => e.name === ".env")?.ignored).toBe(true);
      expect(body.ignoredOmitted).toBeUndefined();
    }
  });

  // @covers FR-01.02
  it("a tailnet or LAN caller does not get ignored entries by default, and is told they were left out", async () => {
    for (const env of [TAILNET, LAN]) {
      const body = (await (await app.request(url(), {}, env)).json()) as Entries;
      const n = body.entries.map((e) => e.name);
      expect(n).toContain("src");
      expect(n).toContain("README.md");
      expect(n).not.toContain(".env");
      expect(n).not.toContain("secrets");
      expect(body.ignoredOmitted).toBe(true);
    }
  });

  // @covers FR-01.02
  it("an unknown peer (no connection info) fails closed: treated as remote", async () => {
    expect(await names(await app.request(url()))).not.toContain(".env");
  });

  // @covers FR-01.02
  it("a proxied request is remote even though the socket peer is loopback", async () => {
    for (const h of [{ "x-forwarded-for": "100.64.0.9" }, { forwarded: "for=100.64.0.9" }, { "x-real-ip": "100.64.0.9" }]) {
      expect(await names(await app.request(url(), { headers: h }, LOCAL))).not.toContain(".env");
    }
  });

  // @covers FR-01.02
  it("documented limit: a loopback peer with no proxy header is local (a loopback proxy must add a forwarded header)", async () => {
    expect(await names(await app.request(url(), {}, LOCAL))).toContain(".env");
  });

  // @covers FR-01.02
  it("the machine's own interface address counts as local (tailscale profile: the owner's own browser)", async () => {
    const own = { incoming: { socket: { remoteAddress: "100.90.80.70" } } };
    expect(await names(await app.request(url(), {}, own))).toContain(".env");
  });

  // @covers FR-01.02
  it("a local browser behind the dev proxy (X-Forwarded-For names a loopback hop) stays local; a LAN hop is remote", async () => {
    // exactly what the Vite dev proxy (http-proxy xfwd) sends for a browser on this machine
    const vite = { "x-forwarded-for": "::1", "x-forwarded-port": "5173", "x-forwarded-proto": "http", "x-forwarded-host": "localhost:5173" };
    expect(await names(await app.request(url(), { headers: vite }, LOCAL))).toContain(".env");
    expect(await names(await app.request(url(), { headers: { "x-forwarded-for": "::1" } }, LOCAL))).toContain(".env");
    // forwarded host/proto/port alone (no address to judge) is proxy evidence: remote
    expect(await names(await app.request(url(), { headers: { "x-forwarded-host": "example.org" } }, LOCAL))).not.toContain(".env");
    expect(await names(await app.request(url(), { headers: { "x-forwarded-for": "127.0.0.1, 192.168.1.9" } }, LOCAL))).not.toContain(".env");
    expect(await names(await app.request(url(), { headers: { forwarded: "for=192.168.1.9;proto=http" } }, LOCAL))).not.toContain(".env");
    expect(await names(await app.request(url(), { headers: { forwarded: "garbage" } }, LOCAL))).not.toContain(".env");
  });

  // @covers FR-01.02
  it("other proxy markers (Via, Tailscale-User-Login, CF-Connecting-IP) make the request remote", async () => {
    for (const h of [{ via: "1.1 x" }, { "tailscale-user-login": "a@b" }, { "cf-connecting-ip": "1.2.3.4" }]) {
      expect(await names(await app.request(url(), { headers: h }, LOCAL))).not.toContain(".env");
    }
  });

  // @covers FR-01.02
  it("env files are withheld from a remote caller even when no .gitignore covers them; templates are not", async () => {
    writeFileSync(path.join(dir, ".gitignore"), "secrets\n"); // .env no longer ignored
    writeFileSync(path.join(dir, ".env.example"), "T=");
    writeFileSync(path.join(dir, ".env.local"), "T=1");
    __clearGitignoreCacheForTests();
    const n = await names(await app.request(url(), {}, TAILNET));
    expect(n).not.toContain(".env");
    expect(n).not.toContain(".env.local");
    expect(n).toContain(".env.example");
    expect(await names(await app.request(url(), {}, LOCAL))).toContain(".env.local");
  });

  // @covers FR-01.02
  it("non-canonical paths (./secrets, src/../secrets, secrets/) cannot dodge the ignored-folder check, and ./ no longer 500s", async () => {
    for (const p of ["./secrets", "src/../secrets", "secrets/"]) {
      const r = await app.request(url(`?path=${encodeURIComponent(p)}`), {}, TAILNET);
      expect(r.status, p).toBe(200);
      expect(((await r.json()) as Entries).entries, p).toEqual([]);
    }
  });

  // @covers FR-01.02
  it("a file ignored only by a NESTED .gitignore or by .git/info/exclude is withheld from a remote caller", async () => {
    mkdirSync(path.join(dir, "config"));
    writeFileSync(path.join(dir, "config", "local-credentials.json"), "{}");
    writeFileSync(path.join(dir, "config", "ok.json"), "{}");
    writeFileSync(path.join(dir, "config", ".gitignore"), "local-credentials.json\nprivate/\n");
    mkdirSync(path.join(dir, "config", "private"));
    writeFileSync(path.join(dir, "config", "private", ".env.local"), "T=1");
    mkdirSync(path.join(dir, ".git", "info"), { recursive: true });
    writeFileSync(path.join(dir, ".git", "info", "exclude"), "scratch.txt\n");
    writeFileSync(path.join(dir, "scratch.txt"), "x");
    __clearGitignoreCacheForTests();
    expect(await names(await app.request(url("?path=config"), {}, TAILNET))).toEqual([".gitignore", "ok.json"]);
    expect(await names(await app.request(url("?path=config/private"), {}, TAILNET))).toEqual([]); // .env.local inside an ignored dir
    expect(await names(await app.request(url(), {}, TAILNET))).not.toContain("scratch.txt");
    // local callers and the explicit option still see them, flagged only by the root rules
    expect(await names(await app.request(url("?path=config&includeIgnored=1"), {}, TAILNET))).toContain("local-credentials.json");
    expect(await names(await app.request(url("?path=config"), {}, LOCAL))).toContain("local-credentials.json");
  });

  // @covers FR-01.02
  it("a Windows-style alias of an ignored folder (trailing dot) cannot list its children", async () => {
    if (process.platform !== "win32") return; // the alias spelling only resolves on win32
    const r = await app.request(url("?path=secrets."), {}, TAILNET);
    const body = (await r.json()) as Entries & { error?: string };
    expect(body.entries ?? []).toEqual([]); // either refused outright or listed empty, never the children
  });

  // @covers FR-01.02
  it("the opted-in response flags nested-ignored and env entries as ignored, so the client toggle can hide them again", async () => {
    mkdirSync(path.join(dir, "config"));
    writeFileSync(path.join(dir, "config", "cred.json"), "{}");
    writeFileSync(path.join(dir, "config", ".gitignore"), "cred.json\n");
    writeFileSync(path.join(dir, ".gitignore"), "secrets\n"); // .env no longer covered by the root file
    __clearGitignoreCacheForTests();
    const nested = (await (await app.request(url("?path=config&includeIgnored=1"), {}, TAILNET)).json()) as Entries;
    expect(nested.entries.find((e) => e.name === "cred.json")?.ignored).toBe(true);
    const root = (await (await app.request(url("?includeIgnored=1"), {}, TAILNET)).json()) as Entries;
    expect(root.entries.find((e) => e.name === ".env")?.ignored).toBe(true);
    // a local caller's flags are unchanged: the nested rule is not applied to the flag
    const local = (await (await app.request(url("?path=config"), {}, LOCAL)).json()) as Entries;
    expect(local.entries.find((e) => e.name === "cred.json")?.ignored).toBe(false);
  });

  // @covers FR-01.02
  it("ignoredDefault marks every remote-default answer, even when nothing was left out", async () => {
    const body = (await (await app.request(url("?path=src"), {}, TAILNET)).json()) as Entries;
    expect(body.ignoredDefault).toBe(true);
    expect(body.ignoredOmitted).toBeUndefined();
    const local = (await (await app.request(url("?path=src"), {}, LOCAL)).json()) as Entries;
    expect(local.ignoredDefault).toBeUndefined();
    const opted = (await (await app.request(url("?path=src&includeIgnored=1"), {}, TAILNET)).json()) as Entries;
    expect(opted.ignoredDefault).toBeUndefined();
  });

  // @covers FR-01.02
  it("the tailscale serve shape (loopback peer + forwarded host/proto/for, with or without a login header) is remote", async () => {
    const base = { "x-forwarded-host": "box.tail1234.ts.net", "x-forwarded-proto": "https", "x-forwarded-for": "100.101.102.103" };
    expect(await names(await app.request(url(), { headers: base }, LOCAL))).not.toContain(".env");
    expect(await names(await app.request(url(), { headers: { ...base, "tailscale-user-login": "me@example.com" } }, LOCAL))).not.toContain(".env");
    // even the weak markers alone (no address header) count as proxy evidence
    const weak = { "x-forwarded-host": "box.tail1234.ts.net", "x-forwarded-proto": "https" };
    expect(await names(await app.request(url(), { headers: weak }, LOCAL))).not.toContain(".env");
  });

  // @covers FR-01.02
  it("a local caller's flags for a symlinked folder follow the link path, as before; a remote caller is also checked against the target", async () => {
    mkdirSync(path.join(dir, "real"));
    writeFileSync(path.join(dir, "real", "k.txt"), "k");
    try {
      symlinkSync(path.join(dir, "secrets"), path.join(dir, "link-to-secrets"), "junction");
    } catch {
      return; // the platform refuses to create a link here
    }
    const local = (await (await app.request(url("?path=link-to-secrets"), {}, LOCAL)).json()) as Entries;
    expect(local.entries.find((e) => e.name === "key.txt")?.ignored).toBe(false); // lexical path link-to-secrets/key.txt is not ignored
    const remote = (await (await app.request(url("?path=link-to-secrets"), {}, TAILNET)).json()) as Entries;
    expect(remote.entries).toEqual([]); // the target is an ignored folder
  });

  // @covers FR-01.02
  it("ignoredOmitted is only set when something was actually withheld", async () => {
    const body = (await (await app.request(url("?path=src"), {}, TAILNET)).json()) as Entries;
    expect(body.entries.map((e) => e.name)).toEqual(["a.ts"]);
    expect(body.ignoredOmitted).toBeUndefined();
  });

  // @covers FR-01.02
  it("includeIgnored=1 is the explicit way: a remote caller then gets the flagged entries", async () => {
    const body = (await (await app.request(url("?includeIgnored=1"), {}, TAILNET)).json()) as Entries;
    expect(body.entries.find((e) => e.name === ".env")?.ignored).toBe(true);
    expect(body.entries.map((e) => e.name)).toContain("secrets");
    expect(body.ignoredOmitted).toBeUndefined();
  });

  // @covers FR-01.02
  it("only the value 1 opts in", async () => {
    for (const q of ["?includeIgnored=0", "?includeIgnored=true", "?includeIgnored="]) {
      expect(await names(await app.request(url(q), {}, TAILNET))).not.toContain(".env");
    }
  });

  // @covers FR-01.02
  it("a remote caller cannot list the children of an ignored directory by default", async () => {
    const body = (await (await app.request(url("?path=secrets"), {}, TAILNET)).json()) as Entries;
    expect(body.entries).toEqual([]);
    expect(body.ignoredOmitted).toBe(true);
    const opted = (await (await app.request(url("?path=secrets&includeIgnored=1"), {}, TAILNET)).json()) as Entries;
    expect(opted.entries.map((e) => e.name)).toEqual(["key.txt"]);
  });
});

describe("GET /file is not part of discovery (FR-01.19 characterization, no behaviour change)", () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "file-remote-"));
    mkdirSync(path.join(dir, "secrets"));
    writeFileSync(path.join(dir, "secrets", "key.txt"), "k");
    writeFileSync(path.join(dir, ".gitignore"), "secrets\n");
    __clearGitignoreCacheForTests();
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  // @covers FR-01.02
  it("a remote caller that already knows an ignored path can still read it: the requirement governs listing only", async () => {
    const app = new Hono();
    app.route("/", createFileRouter({ getProjectById: () => ({ id: "p", name: "p", path: dir }) }));
    const r = await app.request("/api/external/projects/p/file?path=secrets/key.txt", {}, TAILNET);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("k");
  });
});
