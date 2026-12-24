import { makeAssistant, writeAssistants } from "../../../test/leadwright-state-fixture.js";
/*
 * decisions-hardening.text-rules.test.ts - failure/concurrency guarantees and the write-path text rules of
 * decisions-hardening.test (split out to keep each file under 300 lines; pure move, setup repeated).
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { createOrgApiRouter } from "../../../routes/org.js";
import { parseProposedEntries } from "../decisions-lock.js";
import { blockDigest } from "../proposed-line.js";
import { normalizeLine, foldForCompare } from "../proposed-grammar.js";
import { performCountersign } from "../countersign-core.js";
import { TS, LEAD, KEY, cp, entry } from "./decisions-hardening.fixtures.js";

describe("decision hardening (failure, concurrency, text rules)", () => {
  let root: string;
  let proposed: string;
  let logged: string;
  let audit: string;
  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), "org-harden-"));
    writeAssistants(root, { "acme-lead": makeAssistant("acme-lead") });
    proposed = path.join(root, "decisions-proposed.md");
    logged = path.join(root, "decision_log.md");
    audit = path.join(root, LEAD, "audit.jsonl");
    mkdirSync(path.join(root, LEAD), { recursive: true });
  });
  afterEach(() => rmSync(root, { recursive: true, force: true }));

  const router = () => createOrgApiRouter({ leadsRoot: root, honoHost: "127.0.0.1" });
  const post = (route: string, body: Record<string, unknown>, headers: Record<string, string> = { "content-type": "application/json" }, raw?: string) =>
    router().request(`/api/org/decisions/${route}`, { method: "POST", headers, body: raw ?? JSON.stringify({ timestamp: TS, leadId: LEAD, ...body }) });
  const auditLines = () => (existsSync(audit) ? readFileSync(audit, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
  const digestOf = (raw: string) => blockDigest(parseProposedEntries(raw)[0].block);

  describe("failure and concurrency guarantees", () => {
    // @covers FR-01.71
    it("an append that fails AFTER the pre-check leaves the entry logged AND listed (audit_unwritable, logged:true); the retry finishes it", async () => {
      writeFileSync(proposed, entry("Line one."));
      let calls = 0;
      const failingNow = () => {
        // the audit append is the only caller of `now`; fail it once like a file that became read-only mid-request
        if (calls++ === 0) throw Object.assign(new Error("EACCES: simulated"), { code: "EACCES" });
        return new Date("2026-11-20T10:00:00.000Z");
      };
      const first = await performCountersign({ leadsRoot: root, author: "op", now: failingNow }, TS, LEAD);
      expect(first.status).toBe("audit_pending");
      expect(readFileSync(logged, "utf8")).toContain("D3F9A1C0E5B7D42A8916C0D2E4F6A8B1C");
      expect(readFileSync(proposed, "utf8")).toContain(KEY); // still listed
      expect(auditLines()).toHaveLength(0);
      const retry = await performCountersign({ leadsRoot: root, author: "op", now: failingNow }, TS, LEAD);
      expect(retry.status).toBe("already_countersigned");
      expect(readFileSync(proposed, "utf8")).not.toContain(KEY);
      expect(auditLines()).toHaveLength(1);
      expect(readFileSync(logged, "utf8").match(/D3F9A1C0E5B7D42A8916C0D2E4F6A8B1C/g)).toHaveLength(1);
    });

    // @covers FR-01.71
    it("two concurrent countersigns with the same digest approve once and write one audit record", async () => {
      const raw = entry("Line one.");
      writeFileSync(proposed, raw);
      const fingerprint = digestOf(raw);
      const [a, b] = await Promise.all([post("countersign", { fingerprint }), post("countersign", { fingerprint })]);
      expect([a.status, b.status]).toEqual([200, 200]);
      const bodies = [await a.json(), await b.json()];
      expect(bodies.filter((x) => x.alreadyCountersigned === false)).toHaveLength(1);
      expect(readFileSync(logged, "utf8").match(/D3F9A1C0E5B7D42A8916C0D2E4F6A8B1C/g)).toHaveLength(1);
      expect(auditLines()).toHaveLength(1);
    });

    // @covers FR-01.71
    it("the text normalisation is idempotent and adversarial emoji samples keep their shape", () => {
      const samples = [
        `${cp(0x2764, 0xfe0f)}${cp(0xfe0f)}`, // heart + selector + stray selector
        `a${cp(0xfe0f)}`, // selector without an emoji base
        `1${cp(0xfe0f, 0x20e3)} ${cp(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467)}`, // keycap + ZWJ family
        `${cp(0x2764, 0xe000, 0xfe0f)}`, // private use between base and selector
        `x${cp(0xa0, 0x2800, 0xd800)}y${cp(0x3000)}z`,
      ];
      for (const t of samples) expect(normalizeLine(normalizeLine(t))).toBe(normalizeLine(t));
      expect(normalizeLine(samples[1])).toBe("a");
      expect(normalizeLine(samples[2])).toBe(`1${cp(0xfe0f, 0x20e3)} ${cp(0x1f468, 0x1f469, 0x1f467)}`);
      expect(normalizeLine(samples[3])).toBe(cp(0x2764));
    });
  });

  describe("E. text rules of the write path", () => {
    // @covers FR-01.71
    it("strips braille blank, private use and lone surrogates; maps Unicode spaces to a plain space", () => {
      expect(normalizeLine(`a${cp(0x2800)}b${cp(0xe000)}c${cp(0xd800)}d${cp(0xdc00)}e`)).toBe("abcde");
      expect(normalizeLine(`a${cp(0xa0)}b${cp(0x3000)}c${cp(0x2003)}d${cp(0x202f)}e`)).toBe("a b c d e");
    });

    // @covers FR-01.71
    it("keeps emoji presentation (VS16 after an emoji base and in a keycap) but strips every other selector", () => {
      const heart = `${cp(0x2764)}${cp(0xfe0f)}`;
      expect(normalizeLine(`Love ${heart}`)).toBe(`Love ${heart}`);
      expect(normalizeLine(`1${cp(0xfe0f, 0x20e3)}`)).toBe(`1${cp(0xfe0f, 0x20e3)}`);
      expect(normalizeLine(`a${cp(0xfe0f)}b${cp(0xfe0e)}c${cp(0xe0100)}`)).toBe("abc");
      expect(normalizeLine(`${heart}${cp(0xfe0f)}`)).toBe(heart); // a second selector is not an emoji base
    });

    // @covers FR-01.71
    it("ZWJ stays stripped (decided); umlauts, CJK and plain emoji survive", () => {
      expect(normalizeLine(`${cp(0x1f468)}${cp(0x200d)}${cp(0x1f469)}`)).toBe(`${cp(0x1f468)}${cp(0x1f469)}`);
      expect(normalizeLine("Prüfung 日本語 🚀 ÄÖÜ ß")).toBe("Prüfung 日本語 🚀 ÄÖÜ ß");
    });

    // @covers FR-01.71
    it("the quote-guard fold agrees with the write path: a line hiding a quote behind these characters is caught", async () => {
      const quote = "The customer said the invoice is wrong and nothing was sent";
      expect(foldForCompare(`${cp(0x2800)}${quote.replace(" ", cp(0xa0))}${cp(0xe000)}${cp(0xfe0f)}`)).toBe(foldForCompare(quote));
      const sneaky = quote.split("").join(cp(0x2800));
      writeFileSync(proposed, entry(`Plain line.\n> ${quote}`));
      const res = await post("countersign", { line: sneaky });
      expect(res.status).toBe(400);
      expect((await res.json()).error).toBe("line_contains_quote");
    });

    // @covers FR-01.71
    it("an UNEDITED approval of an everyday line logs the exact line, edited:false", async () => {
      const line = "Ship 🚀 Prüfung 日本";
      writeFileSync(proposed, entry(line));
      const res = await post("countersign", {});
      expect(res.status).toBe(200);
      expect((await res.json()).edited).toBe(false);
      expect(readFileSync(logged, "utf8")).toContain(`\n- ${line}\n`);
      expect(auditLines()[0].data.edit).toBe("approved_as_proposed");
    });
  });
});
