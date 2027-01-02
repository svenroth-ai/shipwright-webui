import { mkdirSync, mkdtempSync, rmSync, writeFileSync, linkSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isFullyQualifiedStoragePath, resolveLeadwrightHome } from "./leadwright-home.js";

let home: string;
let legacy: string;
let current: string;
beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), "lw-home-"));
  legacy = path.join(home, ".claude", "leads");
  current = path.join(home, ".leadwright");
});
afterEach(() => rmSync(home, { recursive: true, force: true }));

describe("Leadwright home discovery", () => {
  it("chooses the new root for a fresh setup without writing it", () => {
    expect(resolveLeadwrightHome({}, home)).toEqual({ root: current, layout: 2, exists: false });
  });
  it("keeps an existing legacy root and refuses two roots", () => {
    mkdirSync(legacy, { recursive: true });
    expect(resolveLeadwrightHome({}, home)).toEqual({ root: legacy, layout: 1, exists: true });
    mkdirSync(current);
    expect(() => resolveLeadwrightHome({}, home)).toThrow(/Two Leadwright storage/);
  });
  it("recognizes a migrated location and refuses an unmarked populated location", () => {
    mkdirSync(current);
    writeFileSync(path.join(current, "leadwright.json"), "{}");
    expect(() => resolveLeadwrightHome({}, home)).toThrow(/no version marker/);
    writeFileSync(path.join(current, "home.version"), "2\n");
    expect(resolveLeadwrightHome({}, home)).toEqual({ root: current, layout: 2, exists: true });
  });
  it("refuses a hardlinked version marker", () => {
    mkdirSync(current);
    const original = path.join(home, "marker");
    writeFileSync(original, "2\n");
    linkSync(original, path.join(current, "home.version"));
    expect(() => resolveLeadwrightHome({}, home)).toThrow(/invalid version marker/);
  });
  it("rejects cwd-dependent overrides and checks Windows and POSIX path forms", () => {
    for (const raw of ["data", "./data", "C:leads"]) {
      expect(() => resolveLeadwrightHome({ SHIPWRIGHT_LEADS_ROOT: raw }, home)).toThrow(/fully qualified/);
    }
    for (const raw of ["C:/leads", "C:\\leads", "\\\\server\\share\\leads"]) expect(isFullyQualifiedStoragePath(raw, "win32")).toBe(true);
    for (const raw of ["C:leads", "\\leads", "/leads", "/c/leads", "data"]) expect(isFullyQualifiedStoragePath(raw, "win32")).toBe(false);
    expect(isFullyQualifiedStoragePath("/leads", "linux")).toBe(true);
    expect(isFullyQualifiedStoragePath("data", "linux")).toBe(false);
  });
  it("preserves an explicit custom root and rejects disagreement", () => {
    const root = path.join(home, "custom");
    mkdirSync(root);
    expect(resolveLeadwrightHome({ SHIPWRIGHT_LEADS_ROOT: root }, home)).toEqual({ root, layout: 1, exists: true });
    expect(() => resolveLeadwrightHome({ SHIPWRIGHT_LEADS_ROOT: root, LEADWRIGHT_LEADS_ROOT: legacy }, home)).toThrow(/overrides disagree/);
  });
  it("refuses interrupted migration and unsafe root files", () => {
    const marker = path.join(home, ".leadwright-migration.pending");
    writeFileSync(marker, "pending");
    expect(() => resolveLeadwrightHome({}, home)).toThrow(/migration is incomplete/);
    expect(() => resolveLeadwrightHome({ SHIPWRIGHT_LEADS_ROOT: current }, home)).toThrow(/migration is incomplete/);
    rmSync(marker);
    writeFileSync(current, "invalid");
    expect(() => resolveLeadwrightHome({}, home)).toThrow(/regular directory/);
  });
});
