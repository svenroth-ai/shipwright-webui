/*
 * shipslog-docs-reader.test.ts — fs-backed contract for
 * readShipsLogDocs (iterate-2026-08-31-shipslog-documents-panel):
 *   - curated Agent Docs / Compliance rows skip silently when missing
 *   - Requirements discovers only planning subdirs with their own spec.md,
 *     excluding iterate/adr/campaigns, with a "NN — Title Case" label
 *   - Iterate lists only flat *.md files (no subdirectories), newest-mtime-first
 *   - an unreadable project root degrades to an empty bundle, never throws
 */

import { describe, it, expect, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync, utimesSync } from "node:fs";
import path from "node:path";
import os from "node:os";

import { readShipsLogDocs } from "./shipslog-docs-reader.js";

describe("readShipsLogDocs", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });
  const tmp = (): string => {
    const d = mkdtempSync(path.join(os.tmpdir(), "shipslogdocs-"));
    dirs.push(d);
    return d;
  };
  const write = (root: string, rel: string, content = "content") => {
    const abs = path.join(root, ...rel.split("/"));
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf-8");
  };

  // @covers FR-01.59
  it("absent project entirely → all four groups empty, no throw", async () => {
    const root = tmp();
    const bundle = await readShipsLogDocs(root);
    expect(bundle).toEqual({ requirements: [], iterateSpecs: [], agentDocs: [], compliance: [], pendingDocUpdates: [], skippedDocUpdates: 0, pendingDocUpdatesUnreadable: false });
  });

  // @covers FR-01.59
  it("agentDocs / compliance: only existing curated files appear, others skipped silently", async () => {
    const root = tmp();
    write(root, ".shipwright/agent_docs/architecture.md");
    write(root, ".shipwright/agent_docs/decision_log.md");
    // build_dashboard.md / conventions.md / design_tokens.md intentionally absent.
    write(root, ".shipwright/compliance/dashboard.md");

    const bundle = await readShipsLogDocs(root);

    expect(bundle.agentDocs.map((r) => r.label).sort()).toEqual(["Architecture", "Decision Log (archive)"]);
    expect(bundle.agentDocs.every((r) => typeof r.when === "string")).toBe(true);
    expect(bundle.compliance.map((r) => r.label)).toEqual(["Dashboard"]);
  });

  // @covers FR-01.59
  it("agentDocs: the decision index and superseded list come before the archive, in the curated order", async () => {
    const root = tmp();
    for (const f of ["build_dashboard", "architecture", "decision_log_index", "decision_log_index_superseded", "decision_log", "conventions", "design_tokens"]) {
      write(root, `.shipwright/agent_docs/${f}.md`);
    }
    const bundle = await readShipsLogDocs(root);
    expect(bundle.agentDocs.map((r) => [r.label, r.path])).toEqual([
      ["Dashboard", ".shipwright/agent_docs/build_dashboard.md"],
      ["Architecture", ".shipwright/agent_docs/architecture.md"],
      ["Decision Index", ".shipwright/agent_docs/decision_log_index.md"],
      ["Superseded decisions", ".shipwright/agent_docs/decision_log_index_superseded.md"],
      ["Decision Log (archive)", ".shipwright/agent_docs/decision_log.md"],
      ["Conventions", ".shipwright/agent_docs/conventions.md"],
      ["Design Tokens", ".shipwright/agent_docs/design_tokens.md"],
    ]);
  });

  // @covers FR-01.59
  it("agentDocs: an older project with only decision_log.md still lists it, labelled as the log", async () => {
    const root = tmp();
    write(root, ".shipwright/agent_docs/decision_log.md");
    const bundle = await readShipsLogDocs(root);
    expect(bundle.agentDocs.map((r) => r.label)).toEqual(["Decision Log (archive)"]);
  });

  it("requirements: discovers a section's spec.md, excludes iterate/adr/campaigns, labels 'NN — Title Case'", async () => {
    const root = tmp();
    write(root, ".shipwright/planning/01-adopted/spec.md");
    write(root, ".shipwright/planning/02-billing-and-invoicing/spec.md");
    write(root, ".shipwright/planning/03-empty-section/README.md"); // no spec.md — excluded
    write(root, ".shipwright/planning/iterate/2026-08-31-x.md");
    write(root, ".shipwright/planning/adr/001-decision.md");
    write(root, ".shipwright/planning/campaigns/some-campaign.md");

    const bundle = await readShipsLogDocs(root);

    expect(bundle.requirements).toHaveLength(2);
    const byLabel = Object.fromEntries(bundle.requirements.map((r) => [r.label, r]));
    expect(byLabel["01 — Adopted"].path).toBe(".shipwright/planning/01-adopted/spec.md");
    expect(byLabel["02 — Billing And Invoicing"]).toBeDefined();
  });

  it("iterateSpecs: only flat *.md files, no subdirectories, newest mtime first", async () => {
    const root = tmp();
    write(root, ".shipwright/planning/iterate/2026-08-01-a.md");
    write(root, ".shipwright/planning/iterate/2026-08-30-b.md");
    write(root, ".shipwright/planning/iterate/notes.txt"); // wrong extension — excluded
    write(root, ".shipwright/planning/iterate/campaigns/nested.md"); // subdirectory — excluded

    const older = path.join(root, ".shipwright/planning/iterate/2026-08-01-a.md");
    const newer = path.join(root, ".shipwright/planning/iterate/2026-08-30-b.md");
    const oldTs = new Date("2026-08-01T00:00:00Z");
    const newTs = new Date("2026-08-30T00:00:00Z");
    utimesSync(older, oldTs, oldTs);
    utimesSync(newer, newTs, newTs);

    const bundle = await readShipsLogDocs(root);

    expect(bundle.iterateSpecs.map((r) => r.label)).toEqual(["2026-08-30-b.md", "2026-08-01-a.md"]);
  });

  // @covers FR-01.59
  it("unreadable project root → empty bundle, never throws", async () => {
    const bundle = await readShipsLogDocs(path.join(os.tmpdir(), "shipslogdocs-does-not-exist-xyz"));
    expect(bundle).toEqual({ requirements: [], iterateSpecs: [], agentDocs: [], compliance: [], pendingDocUpdates: [], skippedDocUpdates: 0, pendingDocUpdatesUnreadable: false });
  });

  // @covers FR-01.59
  it("pending doc updates: valid bullet files listed in fold order, others counted (S5b)", async () => {
    const root = tmp();
    const dir = ".shipwright/agent_docs/decision-drops/bullets";
    write(root, `${dir}/conventions--iterate-2026-11-02-b--0a1b2c3d--11111111.md`, "- **iterate-2026-11-02-b** second (2026-11-02)\n");
    write(root, `${dir}/architecture--iterate-2026-11-01-a--0a1b2c3d--22222222.md`, "- **iterate-2026-11-01-a** first (2026-11-01)\n");
    write(root, `${dir}/architecture--iterate-2026-11-01-a--0a1b2c3d--33333333.md`, "- one\n- two\n");
    write(root, `${dir}/notes.md`, "- not a bullet name\n");
    write(root, `${dir}/.gitkeep`, "");
    const bundle = await readShipsLogDocs(root);
    expect(bundle.pendingDocUpdates.map((r) => r.label)).toEqual([
      "Architecture · **iterate-2026-11-01-a** first (2026-11-01)",
      "Conventions · **iterate-2026-11-02-b** second (2026-11-02)",
    ]);
    expect(bundle.pendingDocUpdates[0]!.path).toBe(`${dir}/architecture--iterate-2026-11-01-a--0a1b2c3d--22222222.md`);
    expect(bundle.pendingDocUpdates[0]!.when).not.toBeNull();
    expect(bundle.skippedDocUpdates).toBe(2);
    expect(bundle.pendingDocUpdatesUnreadable).toBe(false);
    expect(bundle.agentDocs).toEqual([]); // the bullets never appear as an agent doc
  });
});

// @covers FR-01.01
describe("an iterate folder that leads out of the project", () => {
  it("lists nothing: the folder is checked once, for all its files", async () => {
    const root = mkdtempSync(path.join(os.tmpdir(), "shipslogdocs-link-"));
    const outside = mkdtempSync(path.join(os.tmpdir(), "shipslogdocs-out-"));
    writeFileSync(path.join(outside, "secret.md"), "x");
    mkdirSync(path.join(root, ".shipwright", "planning"), { recursive: true });
    symlinkSync(outside, path.join(root, ".shipwright", "planning", "iterate"), "junction");
    expect((await readShipsLogDocs(root)).iterateSpecs).toEqual([]);
    rmSync(root, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  });
});
