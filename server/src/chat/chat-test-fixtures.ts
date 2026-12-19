/*
 * chat-test-fixtures.ts — loads the sanitized CLI recordings in ./fixtures for
 * the unit tests (FR-01.86). Test-only helper; the recordings come from the
 * live contract test (chat-cli-contract.live.test.ts).
 */
import { readFileSync } from "node:fs";
import path from "node:path";

import { parseCliLine, type CliEvent } from "./chat-protocol.js";

export const FIXTURE_DIR = path.join(import.meta.dirname, "fixtures");

export function fixtureLines(name: string): string[] {
  return readFileSync(path.join(FIXTURE_DIR, `${name}.stream.txt`), "utf8")
    .split("\n")
    .map((l) => l.replace(/\r$/, ""))
    .filter((l) => l.trim() !== "");
}

export function fixtureEvents(name: string): CliEvent[] {
  return fixtureLines(name).map(parseCliLine);
}
