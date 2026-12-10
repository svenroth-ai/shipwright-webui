/*
 * doc-routing.test.ts — the doc-inbox routing records as a source of a run's
 * documentation updates (agent-docs B1 shape, `lib/doc_inbox.py`): one JSON per
 * note under decision-drops/routing/, {file, target, run_key, answer,
 * answered_by, applied}. A missing or odd record is skipped and counted, never
 * thrown; an unanswered record is the normal waiting state and is not shown.
 *
 * @covers FR-01.66
 */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { readRunRouting, runRoutingFiles } from "./doc-routing.js";

const RUN = "iterate-2026-12-09-demo";
const ROUTING = [".shipwright", "agent_docs", "decision-drops", "routing"];

let root = "";
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = "";
});

function project(): string {
  root = mkdtempSync(path.join(tmpdir(), "docrouting-"));
  mkdirSync(path.join(root, ...ROUTING), { recursive: true });
  return root;
}
/**
 * Write `<target>--<key>--00000000--<nonce>.json`. An object body gets `file` (the note's name,
 * `….md`) and `target` from the file name unless it names its own, as the Python writer does.
 */
function record(r: string, target: string, nonce: string, body: unknown, key = RUN): string {
  const name = `${target}--${key}--00000000--${nonce}`;
  const full = typeof body === "string" ? body : JSON.stringify({ file: `${name}.md`, target, ...(body as object) });
  writeFileSync(path.join(r, ...ROUTING, `${name}.json`), full);
  return `${name}.md`;
}
const answered = (over: Record<string, unknown> = {}) => ({
  run_key: RUN, answer: "rule", answered_by: "distillation", applied: true, ...over,
});

// @covers FR-01.66
describe("readRunRouting", () => {
  it("reads this run's answered records in file-name order, without any text", () => {
    const r = project();
    const b = record(r, "conventions", "bbbbbbbb", answered({ answer: "check", answered_by: "operator" }));
    const a = record(r, "architecture", "aaaaaaaa", answered());
    record(r, "architecture", "cccccccc", answered({ run_key: "iterate-2026-01-01-other" }), "iterate-2026-01-01-other");
    const out = readRunRouting(r, RUN);
    expect(out.skipped).toBe(0);
    expect(out.unreadable).toBe(false);
    expect(out.records).toEqual([
      { file: a, target: "architecture", answer: "rule", answeredBy: "distillation", applied: true },
      { file: b, target: "conventions", answer: "check", answeredBy: "operator", applied: true },
    ]);
  });

  it("an unanswered record is the waiting state: not listed, not counted", () => {
    const r = project();
    record(r, "architecture", "aaaaaaaa", { run_key: RUN, text: "- a note", proposal: "rule", answer: "" });
    expect(readRunRouting(r, RUN)).toMatchObject({ records: [], skipped: 0 });
  });

  it("a record without answered_by still counts (the producer applies it), as 'unknown'; text is carried for binding only", () => {
    const r = project();
    const n = record(r, "conventions", "00000001", answered({ answered_by: undefined, applied: false, text: "- the note" }));
    expect(readRunRouting(r, RUN).records).toEqual([
      { file: n, target: "conventions", answer: "rule", answeredBy: "unknown", applied: false, text: "- the note" },
    ]);
  });

  it("odd records are skipped and counted, never thrown", () => {
    const r = project();
    record(r, "architecture", "00000001", "{ not json");
    record(r, "architecture", "00000002", "[1,2]");
    record(r, "architecture", "00000003", answered({ answer: "maybe" }));
    record(r, "architecture", "00000004", answered({ target: "elsewhere" }));
    record(r, "architecture", "00000005", answered({ answered_by: 7 }));
    record(r, "architecture", "00000007", answered({ file: "" }));
    record(r, "architecture", "00000008", {}); // no answer at all is not the waiting shape
    record(r, "architecture", "00000009", answered({ applied: "true" })); // a present non-boolean
    record(r, "architecture", "0000000a", answered({ file: "architecture--other--00000000--0000000a.md" })); // names another note
    record(r, "architecture", "0000000b", answered({ target: "conventions" })); // target disagrees with the file name
    const good = record(r, "architecture", "00000006", answered()); // the one good record
    const out = readRunRouting(r, RUN);
    expect(out.records.map((x) => x.file)).toEqual([good]);
    expect(out.skipped).toBe(10);
  });

  it("a record whose content names another run is not this run's, and not counted", () => {
    const r = project();
    record(r, "architecture", "00000001", answered({ run_key: "iterate-2026-01-01-other" }));
    expect(readRunRouting(r, RUN)).toMatchObject({ records: [], skipped: 0 });
  });

  describe("the release ledger decided.jsonl (the durable trace: the record and the note are removed once applied)", () => {
    const line = (file: string, over: Record<string, unknown> = {}) =>
      JSON.stringify({ file, answer: "rule", answered_by: "operator", votes: {}, text_sha256: "0".repeat(64), ...over });
    const ledger = (r: string, lines: string[]) => writeFileSync(path.join(r, ...ROUTING, "decided.jsonl"), `${lines.join("\n")}\n`);
    const note = (target: string, nonce: string, key = RUN) => `${target}--${key}--00000000--${nonce}.md`;

    it("a ledger line is an applied record of its run, target and key taken from the note name", () => {
      const r = project();
      ledger(r, [line(note("conventions", "00000001"), { answer: "delete" }), line(note("architecture", "00000002", "iterate-2026-01-01-other"))]);
      expect(readRunRouting(r, RUN)).toEqual({
        records: [{ file: note("conventions", "00000001"), target: "conventions", answer: "delete", answeredBy: "operator", applied: true }],
        skipped: 0,
        unreadable: false,
      });
    });

    it("a note with both a leftover record and a ledger line is listed once", () => {
      const r = project();
      const n = record(r, "architecture", "00000001", answered());
      ledger(r, [line(n)]);
      expect(readRunRouting(r, RUN).records.map((x) => x.file)).toEqual([n]);
    });

    it("an odd ledger line is counted, one of another run or a blank line is not; no ledger is fine", () => {
      const r = project();
      expect(readRunRouting(r, RUN).skipped).toBe(0);
      ledger(r, ["{ nope", "", line(note("conventions", "00000001"), { answer: "maybe" }), line(note("conventions", "00000002"), { answered_by: 7 }),
        line(note("architecture", "00000003", "iterate-2026-01-01-other"), { answer: "maybe" }), line("not-a-note-name.md")]);
      const out = readRunRouting(r, RUN);
      expect(out.records).toEqual([]);
      // an unparseable line or a name that is not a note cannot be told apart from this run's, so they count
      expect(out.skipped).toBe(4);
    });

    it("a ledger that cannot be read is unreadable, never none", () => {
      const r = project();
      mkdirSync(path.join(r, ...ROUTING, "decided.jsonl"));
      expect(readRunRouting(r, RUN).unreadable).toBe(true);
    });
  });

  it("a symlinked record is skipped and counted", () => {
    const r = project();
    const target = path.join(r, "outside.json");
    writeFileSync(target, JSON.stringify(answered({ file: "x.md", target: "architecture" })));
    try {
      symlinkSync(target, path.join(r, ...ROUTING, `architecture--${RUN}--00000000--00000001.json`));
    } catch {
      return; // no symlink privilege on this host
    }
    expect(readRunRouting(r, RUN)).toMatchObject({ records: [], skipped: 1 });
  });

  it("no routing folder reads as none; one that cannot be read is unreadable", () => {
    root = mkdtempSync(path.join(tmpdir(), "docrouting-"));
    expect(readRunRouting(root, RUN)).toEqual({ records: [], skipped: 0, unreadable: false });
    mkdirSync(path.join(root, ".shipwright", "agent_docs", "decision-drops"), { recursive: true });
    writeFileSync(path.join(root, ...ROUTING), "a file where the folder should be");
    expect(readRunRouting(root, RUN).unreadable).toBe(true);
  });

  it("runRoutingFiles lists this run's record files for the source revision", () => {
    const r = project();
    record(r, "architecture", "00000001", answered());
    record(r, "architecture", "00000002", answered(), "iterate-2026-01-01-other");
    expect(runRoutingFiles(r, RUN)).toEqual([`architecture--${RUN}--00000000--00000001.json`]);
  });
});
