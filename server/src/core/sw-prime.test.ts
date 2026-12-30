/*
 * The first status read of a 2.0 project starts before its board is opened.
 * Invented projects only.
 */
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterAll, describe, expect, it } from "vitest";

import { combineSwPrimers, primeAllSwStatus } from "./sw-prime.js";
import { createSwDocuments } from "./sw-documents.js";
import { createSwKeptStore, removeOldSwStatusFolder } from "./sw-kept-store.js";
import { ProjectManager } from "./project-manager.js";
import { createProjectRoutes } from "../routes/projects.js";
import type { SwProject } from "./sw-board.js";

const dir = mkdtempSync(path.join(tmpdir(), "sw-prime-"));
writeFileSync(path.join(dir, "sw.py"), "");
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("priming the Shipwright 2.0 status", () => {
  // @covers FR-01.01
  it("primes 2.0 projects with sw.py only and drops a project that is no longer 2.0", () => {
    const list: SwProject[] = [
      { id: "old", path: dir, settings: {} },
      { id: "bare", path: path.join(dir, "none"), settings: { shipwrightVersion: "2.0" } },
      { id: "new", path: dir, settings: { shipwrightVersion: "2.0" } },
    ];
    const primed: Array<[string, () => boolean]> = [];
    const projects = { getAll: () => list, getById: (id: string) => list.find((p) => p.id === id) };
    primeAllSwStatus(projects, { prime: (p, wanted) => primed.push([p, wanted]), forget: () => {} });
    expect(primed.map(([p]) => p)).toEqual([dir]);
    const [, wanted] = primed[0];
    expect(wanted()).toBe(true);
    list[2] = { id: "new", path: dir, settings: { shipwrightVersion: "1.0" } };
    expect(wanted()).toBe(false);
  });
});

describe("project routes and the first status read", () => {
  // @covers FR-01.01
  it("primes when a project is saved as 2.0 and forgets it when it leaves 2.0 or is removed", async () => {
    const manager = new ProjectManager(path.join(dir, "projects.json"), {
      readFile: async () => "[]",
      writeFile: async () => {},
      existsSync: () => true,
      mkdirSync: () => {},
      readdirSync: () => [],
    });
    const calls: string[] = [];
    const app = new Hono().route(
      "/",
      createProjectRoutes(manager, undefined, undefined, {
        prime: (p) => calls.push(`prime ${path.basename(p)}`),
        forget: (p) => calls.push(`forget ${path.basename(p)}`),
      }),
    );
    const send = (url: string, method: string, body?: unknown) =>
      app.request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const settings = (shipwrightVersion: string) => ({ settings: { shipwrightVersion } });
    const created = await send("/api/projects", "POST", { name: "P", path: dir, profile: "custom", ...settings("2.0") });
    const url = `/api/projects/${((await created.json()) as { data: { id: string } }).data.id}`;
    expect(calls.splice(0)).toEqual([`prime ${path.basename(dir)}`]);
    await send(url, "PATCH", { name: "Renamed" });
    expect(calls.splice(0)).toEqual([]);
    await send(url, "PATCH", settings("1.0"));
    expect(calls.splice(0)).toEqual([`forget ${path.basename(dir)}`]);
    await send(url, "PATCH", settings("2.0"));
    expect(calls.splice(0)).toEqual([`prime ${path.basename(dir)}`]);
    const moved = path.join(dir, "moved");
    mkdirSync(moved);
    writeFileSync(path.join(moved, "sw.py"), "");
    await send(url, "PATCH", { path: moved });
    expect(calls.splice(0)).toEqual([`forget ${path.basename(dir)}`, "prime moved"]);
    await send(url, "DELETE");
    expect(calls.splice(0)).toEqual(["forget moved"]);
  });
});

describe("kept results when a project leaves 2.0", () => {
  const AT = "2026-12-01T00:00:00Z";
  const DOC = ["show", "--documents"];

  // @covers FR-01.60
  it("stay while another 2.0 project uses the folder, and go with the last one", async () => {
    const store = createSwKeptStore(path.join(dir, "kept"));
    await store.save(dir, DOC, "{}", AT);
    const manager = new ProjectManager(path.join(dir, "two.json"), {
      readFile: async () => "[]",
      writeFile: async () => {},
      existsSync: () => true,
      mkdirSync: () => {},
      readdirSync: () => [],
    });
    const none = { prime: () => {}, forget: () => {} };
    const documents = createSwDocuments({ hasEntry: () => true, store, spawn: (() => new Promise(() => {})) as never });
    const primer = combineSwPrimers(none, { prime: () => {}, forget: documents.forget });
    const app = new Hono().route("/", createProjectRoutes(manager, undefined, undefined, primer));
    const send = (url: string, method: string, body?: unknown) =>
      app.request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const create = async (name: string) => {
      const res = await send("/api/projects", "POST", { name, path: dir, profile: "custom", settings: { shipwrightVersion: "2.0" } });
      return `/api/projects/${((await res.json()) as { data: { id: string } }).data.id}`;
    };
    const first = await create("one");
    const second = await create("two");

    await send(first, "PATCH", { settings: { shipwrightVersion: "1.0" } });
    await new Promise((r) => setTimeout(r, 30));
    expect(store.load(dir, DOC)).not.toBeNull();

    await send(second, "DELETE");
    await new Promise((r) => setTimeout(r, 30));
    expect(store.load(dir, DOC)).toBeNull();
  });
});

// @covers FR-01.01
it("deletes the folder of the earlier status store", async () => {
  const old = path.join(dir, "data", "sw-status");
  mkdirSync(old, { recursive: true });
  writeFileSync(path.join(old, "a.json"), "{}");
  await removeOldSwStatusFolder(path.join(dir, "data"));
  expect(existsSync(old)).toBe(false);
});
