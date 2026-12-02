/**
 * Runs EXACTLY `LIVE_TEST_FILES` (scripts/live-test-manifest.ts) with the live
 * gate set: `npm run test:live` in server/. A release-time and on-demand
 * ritual for a person with an authenticated `claude` CLI on PATH; never run by
 * CI (server/src/live-test-gate.test.ts checks every workflow).
 *
 * A plain script instead of `VAR=1 vitest ...` in package.json: the inline
 * form is POSIX-shell-only. `--no-file-parallelism`: every file starts a real
 * claude process, and several at once contend for the same host and API.
 */
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { LIVE_GATE_ENV, LIVE_TEST_FILES } from "./live-test-manifest.js";

const repoRoot = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverDir = path.join(repoRoot, "server");
const files = LIVE_TEST_FILES.map((f) => path.relative(serverDir, path.join(repoRoot, f)));

// vitest's own JS entry under the running node: no `npx` (a .cmd shim on
// Windows that would need a shell) and no shell at all.
const vitestEntry = path.join(serverDir, "node_modules", "vitest", "vitest.mjs");
const args = [vitestEntry, "run", "--config", "vitest.live.config.ts", "--no-file-parallelism", ...files];
const result = spawnSync(process.execPath, args, {
  cwd: serverDir,
  stdio: "inherit",
  env: { ...process.env, [LIVE_GATE_ENV]: "1" },
  shell: false,
});
if (result.error) {
  console.error(`live tests did not start: ${result.error.message}`);
  process.exit(1);
}
process.exit(result.status ?? 1);
