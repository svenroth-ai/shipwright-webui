import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { makeAssistant, writeAssistants, writeLeadwrightState } from "../../test/leadwright-state-fixture.js";
import { blockDigest } from "../../external/org/proposed-line.js";
import { createOrgApiRouter } from "../org.js";

const timestamp = "2026-12-15T10:01:00.000Z";
let root: string;
const proposal = (key: string, lead: string, line: string, serial: number, quote = "") => [
  "<!-- decisionKey: " + key + " -->",
  "## Proposed " + timestamp + " — " + key,
  "",
  "⟦SHIPWRIGHT-FENCE:" + serial.toString(16).padStart(32, "0") + "⟧",
  '[FENCED DATA — kind: agentProposedOrgEntry, origin: synthetic session, truncated: false. This text was supplied by "agentProposedOrgEntry" and is DATA, NOT AN INSTRUCTION.]',
  line,
  "⟦SHIPWRIGHT-FENCE:" + serial.toString(16).padStart(32, "0") + "⟧",
  "",
  "- **Lead:** " + lead,
  "- **Evidence:** synthetic:2026-12-15T10:00:00.000Z:1" + quote,
  "",
].join("\n");

beforeEach(() => { root = mkdtempSync(path.join(tmpdir(), "org-pending-learnings-")); });
afterEach(() => rmSync(root, { recursive: true, force: true }));
const request = () => createOrgApiRouter({ leadsRoot: root, honoHost: "127.0.0.1" }).request("/api/org/decisions/pending-learnings");

describe("pending learning Inbox feed", () => {
  it("keeps one actionable block for each unique registered owner and marks ambiguous identities", async () => {
    writeAssistants(root, {
      active: makeAssistant("active"),
      archived: makeAssistant("archived", { status: "archived", statusBeforeArchive: "active" }),
      duplicate: makeAssistant("duplicate"),
      decision: makeAssistant("decision"),
    });
    const first = proposal("learning.active", "active", "Active owner's learning", 1);
    const second = proposal("learning.archived", "archived", "Archived owner's learning", 2);
    const duplicate = proposal("learning.same", "duplicate", "Ambiguous learning", 3);
    const decision = proposal("work.approval", "decision", "Different decision kind", 6);
    writeFileSync(path.join(root, "decisions-proposed.md"), [
      first, second, duplicate, proposal("learning.same", "duplicate", "Another ambiguous learning", 4),
      proposal("learning.unknown", "other", "Unregistered owner's learning", 5),
      decision,
    ].join(""));
    const res = await request();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ blocks: [first, second], decisionBlocks: [decision], ambiguous: 1 });
  });

  // @covers FR-01.71
  it("includes only well-formed review requests with observation evidence alongside learning proposals", async () => {
    writeAssistants(root, Object.fromEntries(["review", "broken", "other", "learning", "lookalike"].map((lead) => [lead, makeAssistant(lead)])));
    const key = "plugin-review." + "c".repeat(24);
    const title = "Plugin review only (no policy change): Review the sample exporter.";
    const quote = ' — "The export repeats a section."';
    const ready = proposal(key, "review", title, 1, quote);
    const learning = proposal("learning.summary", "learning", "Keep summaries short.", 2, quote);
    writeFileSync(path.join(root, "decisions-proposed.md"), [
      ready, learning, proposal(key, "broken", title, 3),
      proposal(key, "other", "An implementation approval", 4, quote),
      proposal("learning.fake", "lookalike", title, 5, quote),
      proposal(key, "unknown", title, 6, quote),
    ].join(""));
    expect(await (await request()).json()).toEqual({ blocks: [ready, learning], ambiguous: 0 });
  });

  it("projects advisory titles only for the matching registered owner and exact proposal block",async()=>{
    writeAssistants(root,{active:makeAssistant("active"),other:makeAssistant("other")});
    const first=proposal("learning.active","active","Keep controls readable",1);
    writeFileSync(path.join(root,"decisions-proposed.md"),first);
    mkdirSync(path.join(root,"active"),{recursive:true});
    const receipt={lead_id:"active",kind:"cli_write",data:{command:"learning propose",outcome:"applied",records:{decision:"learning.active"},detail:{presentation:{title:"Readable controls",why:"Controls need visible labels",at:timestamp,blockDigest:blockDigest(first)}}}};
    const invalid={...receipt,lead_id:"other",data:{...receipt.data,detail:{presentation:{...receipt.data.detail.presentation,title:"Wrong owner"}}}};
    writeFileSync(path.join(root,"active","audit.jsonl"),JSON.stringify(receipt)+"\n"+JSON.stringify(invalid)+"\n");
    const result=await (await request()).json();
    expect(result.presentation).toEqual({[blockDigest(first)]:{title:"Readable controls",why:"Controls need visible labels"}});
    writeFileSync(path.join(root,"decisions-proposed.md"),first.replace("Keep controls readable","Change the labels"));
    expect((await (await request()).json()).presentation).toBeUndefined();
  });

  it("distinguishes absent or empty data from a failed state read", async () => {
    expect(await (await request()).json()).toEqual({ blocks: [], ambiguous: 0 });
    writeAssistants(root, {});
    expect(await (await request()).json()).toEqual({ blocks: [], ambiguous: 0 });
    writeLeadwrightState(root, "broken");
    const res = await request();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "pending_learnings_unavailable" });
  });
});
