/*
 * leadwright-state-reader.fixtures.ts - the shared setup of leadwright-state-reader.test and its split-off parts (pure move, nothing edited).
 */
import { afterEach, beforeEach } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RACY_WINDOW_MS, resetLeadwrightStateCache } from "./leadwright-state-reader.js";

export const VENDORED_SCHEMA = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "vendor",
  "leadwright",
  "leadwright-state.schema.json",
);

export let leadsRoot: string;

/** A clock safely past the racy window, so a freshly written file is cacheable. */
export const LATER = () => Date.now() + RACY_WINDOW_MS + 60_000;

beforeEach(() => {
  leadsRoot = mkdtempSync(path.join(tmpdir(), "lw-state-reader-"));
  resetLeadwrightStateCache();
});

afterEach(() => {
  rmSync(leadsRoot, { recursive: true, force: true });
});
