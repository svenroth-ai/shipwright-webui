import { mkdtemp, mkdir, readFile, writeFile, rm, link, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { lock } from "proper-lockfile";
import { afterEach, beforeEach, expect, it } from "vitest";

import { createOperatorRouteGuard } from "../../lib/operator-route-guard.js";
import { resolveTrustedOrigins } from "../../lib/resolveTrustedOrigins.js";
import { registerOrgPrincipalRoute } from "../org-principal.js";

let root: string;
let lead: string;
let file: string;
const url = "/api/org/principal";
const headers = { origin: "http://localhost:5173", "sec-fetch-site": "same-origin", "content-type": "application/json" };
const blank = { revision: null, before: "# Profile\n", after: "" };

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), "principal-fixture-"));
  lead = path.join(root, "leads");
  file = path.join(lead, "principal.md");
  await mkdir(lead);
});
afterEach(() => rm(root, { recursive: true, force: true }));

function fixture(ready = true) {
  const app = new Hono();
  registerOrgPrincipalRoute(app, {
    leadsRoot: lead, honoHost: "127.0.0.1", leadwrightCheckoutRoot: undefined,
    operatorGuard: createOperatorRouteGuard({ policy: resolveTrustedOrigins({}), audit: () => {} }),
    secretDeps: { env: {}, homedir: () => root, readFileSync: () => ready ? "z".repeat(43) : "invalid" },
  });
  return {
    get: (override = {}) => app.request(url, { headers: { "sec-fetch-site": "same-origin", ...override } }),
    post: (body: unknown, override = {}) => app.request(url, {
      method: "POST", headers: { ...headers, ...override }, body: JSON.stringify(body),
    }),
  };
}

// @covers FR-01.71
it("leaves an absent profile alone until an explicit create, then refuses a second create", async () => {
  const { get, post } = fixture();
  const empty = await get();
  expect(empty.headers.get("cache-control")).toBe("no-store");
  expect(await empty.json()).toEqual({ revision: null, before: "", after: "", approved: "" });
  await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });
  expect((await post({ ...blank, before: " " })).status).toBe(422);
  const created = await post(blank);
  expect(created.status).toBe(200);
  expect(await created.json()).toMatchObject({ before: "# Profile\n", revision: expect.stringMatching(/^[a-f0-9]{64}$/) });
  expect((await post(blank)).status).toBe(412);
  expect(await readFile(path.join(lead, "sharedprofile.md"), "utf8")).toBe(blank.before);
});

// @covers FR-01.71
it("preserves the operator-approved section byte for byte and refuses a stale revision or newly forged section", async () => {
  const { get, post } = fixture();
  const approved = "## Learnings approved by the operator\r\n\r\n- Accepted rule.\r\n\r\n";
  const next = "## More context\r\nDetails.\r\n";
  await writeFile(file, "# Profile\r\n" + approved + next);
  const current = await (await get()).json();
  expect(current).toMatchObject({ before: "# Profile\r\n", approved, after: next });
  const body = { revision: current.revision, before: "# New title", after: next };
  expect((await post({ ...body, before: approved })).status).toBe(422);
  expect((await post({ ...body, after: "would enter the protected section" })).status).toBe(422);
  expect((await post(body)).status).toBe(200);
  expect(await readFile(path.join(lead, "sharedprofile.md"), "utf8")).toBe("# New title\r\n" + approved + next);
  await expect(readFile(file)).rejects.toMatchObject({ code: "ENOENT" });
  expect((await post(body)).status).toBe(412);
});

// @covers FR-01.71
it("shares the canonical proper-lockfile lock with promotion", async () => {
  const { get, post } = fixture();
  await writeFile(file, "Before\n");
  const { revision } = await (await get()).json();
  const release = await lock(file, { stale: 300_000, update: 1000, realpath: true });
  try {
    expect(await (await post({ ...blank, revision })).json()).toEqual({ error: "principal_busy" });
    await writeFile(file, "Promoted while locked\n");
  } finally {
    await release();
  }
  expect((await post({ ...blank, revision })).status).toBe(412);
  expect(await readFile(file, "utf8")).toBe("Promoted while locked\n");
});

// @covers FR-01.71
it("refuses cross-site, missing credentials, arbitrary paths, non-JSON and invalid UTF-8", async () => {
  const { get, post } = fixture();
  expect((await post(blank, { "sec-fetch-site": "cross-site" })).status).toBe(403);
  expect((await post(blank, { "sec-fetch-site": "" })).status).toBe(403);
  expect((await post(blank, { "content-type": "text/plain" })).status).toBe(415);
  expect((await post({ ...blank, path: "conventions.md" })).status).toBe(400);
  expect((await fixture(false).get()).status).toBe(503);
  expect((await fixture(false).post(blank)).status).toBe(503);
  await writeFile(file, Buffer.from([0xc0, 0xaf]));
  expect((await get()).status).toBe(422);
});

// @covers FR-01.71
it("refuses a hardlinked profile before reading or writing it", async () => {
  const { get, post } = fixture();
  const outside = path.join(root, "outside.md");
  await writeFile(outside, "Must stay outside");
  await link(outside, file);
  expect((await get()).status).toBe(403);
  expect((await post(blank)).status).toBe(403);
  expect(await readFile(outside, "utf8")).toBe("Must stay outside");
});

// @covers FR-01.71
it.skipIf(process.platform === "win32")("refuses a symlink even when it points to a missing file", async () => {
  const { get, post } = fixture();
  const missing = path.join(root, "missing.md");
  await symlink(missing, file);
  expect((await get()).status).toBe(403);
  expect((await post(blank)).status).toBe(403);
  await expect(readFile(missing)).rejects.toMatchObject({ code: "ENOENT" });
});

// @covers FR-01.71
it("leaves a directory at the profile path untouched", async () => {
  const { get, post } = fixture();
  await mkdir(file);
  expect((await get()).status).toBe(403);
  expect((await post(blank)).status).toBe(403);
});

// @covers FR-01.71
it.skipIf(process.platform === "win32")("never reads or overwrites a linked profile target", async () => {
  const { get, post } = fixture();
  const outside = path.join(root, "outside.md");
  await writeFile(outside, "Private");
  await symlink(outside, file);
  expect((await get()).status).toBe(403);
  expect((await post(blank)).status).toBe(403);
  expect(await readFile(outside, "utf8")).toBe("Private");
});

// @covers FR-01.71
it("refuses a profile migration when both names exist and preserves both files", async () => {
  const { get, post } = fixture();
  const canonical = path.join(lead, "sharedprofile.md");
  await writeFile(file, "Legacy preferences.\n");
  const current = await (await get()).json();
  await writeFile(canonical, "Independent profile.\n");
  expect((await get()).status).toBe(412);
  expect((await post({ ...blank, revision: current.revision })).status).toBe(412);
  expect(await readFile(file, "utf8")).toBe("Legacy preferences.\n");
  expect(await readFile(canonical, "utf8")).toBe("Independent profile.\n");
});
