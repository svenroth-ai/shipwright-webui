/*
 * Task-state list: validation, store, routes.
 * iterate-2026-12-02-board-task-state-search-triage-perf.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { createTaskStatesRoutes } from "../routes/task-states.js";
import {
  BUILTIN_TASK_STATES,
  DEFAULT_CUSTOM_TASK_STATES,
  isTaskStateId,
  normalizeCustomTaskStates,
} from "./task-states.js";
import { TaskStatesStore } from "./task-states-store.js";

describe("normalizeCustomTaskStates", () => {
  // @covers FR-01.01
  it("keeps valid ids, generates missing ones, forces column null", () => {
    const r = normalizeCustomTaskStates([
      { id: "qa", label: " QA ", color: "teal", column: "done" },
      { label: "Later", color: "slate" },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value[0]).toEqual({ id: "qa", label: "QA", color: "teal", column: null });
    expect(r.value[1].id).toMatch(/^ts-[0-9a-f]{8}$/);
  });

  // @covers FR-01.01
  it.each([
    ["non-array", {}],
    ["bad color", [{ label: "x", color: "#f00" }]],
    ["empty label", [{ label: "  ", color: "red" }]],
    ["long label", [{ label: "x".repeat(33), color: "red" }]],
    ["control char", [{ label: "a\u0007b", color: "red" }]],
    ["builtin id", [{ id: "builtin-done", label: "x", color: "red" }]],
    ["builtin label (case-insensitive)", [{ label: "done", color: "red" }]],
    ["duplicate label", [{ label: "A", color: "red" }, { label: "a", color: "blue" }]],
    ["duplicate id", [{ id: "x", label: "A", color: "red" }, { id: "x", label: "B", color: "red" }]],
    ["bad id", [{ id: "Bad Id", label: "A", color: "red" }]],
  ])("rejects %s", (_name, input) => {
    expect(normalizeCustomTaskStates(input).ok).toBe(false);
  });

  // @covers FR-01.01
  it("caps the custom list at 30", () => {
    const many = Array.from({ length: 31 }, (_, i) => ({ label: `s${i}`, color: "red" }));
    expect(normalizeCustomTaskStates(many).ok).toBe(false);
  });

  // @covers FR-01.01
  it("isTaskStateId is a slug check", () => {
    expect(isTaskStateId("under-review")).toBe(true);
    expect(isTaskStateId("Under")).toBe(false);
    expect(isTaskStateId(7)).toBe(false);
  });
});

describe("TaskStatesStore + routes", () => {
  let dir: string;
  let file: string;
  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), "task-states-"));
    file = path.join(dir, "sub", "task-states.json");
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  // @covers FR-01.01
  it("fresh install serves builtins + seeded defaults and writes nothing", () => {
    const list = new TaskStatesStore(file).list();
    expect(list.slice(0, 3).map((s) => s.id)).toEqual(BUILTIN_TASK_STATES.map((b) => b.id));
    expect(list.slice(3).map((s) => s.label)).toEqual(DEFAULT_CUSTOM_TASK_STATES.map((s) => s.label));
    expect(() => readFileSync(file)).toThrow();
  });

  // @covers FR-01.01
  it("a saved list is authoritative (defaults may be deleted); builtins are never persisted", async () => {
    const store = new TaskStatesStore(file);
    const res = await store.replaceCustom([{ id: "qa", label: "QA", color: "teal" }]);
    expect(res.ok).toBe(true);
    expect(new TaskStatesStore(file).list().map((s) => s.id)).toEqual([
      "builtin-backlog",
      "builtin-in-progress",
      "builtin-done",
      "qa",
    ]);
    const onDisk = JSON.parse(readFileSync(file, "utf-8")) as { custom: { id: string }[] };
    expect(onDisk.custom.map((s) => s.id)).toEqual(["qa"]);
    const empty = await store.replaceCustom([]);
    expect(empty.ok && empty.states.length).toBe(3);
  });

  // @covers FR-01.01
  it("a corrupt file degrades to the defaults instead of throwing", () => {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, "{ not json");
    expect(new TaskStatesStore(file).list().length).toBe(3 + DEFAULT_CUSTOM_TASK_STATES.length);
  });

  // @covers FR-01.01
  it("GET/PUT round-trip; PUT ignores builtins sent back and 400s on invalid input", async () => {
    const app = createTaskStatesRoutes(new TaskStatesStore(file));
    const get = (await (await app.request("/api/task-states")).json()) as {
      data: { id: string; builtin?: true }[];
    };
    expect(get.data.filter((s) => s.builtin)).toHaveLength(3);

    const put = await app.request("/api/task-states", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ states: [...get.data.slice(0, 3), { label: "Parked", color: "pink" }] }),
    });
    expect(put.status).toBe(200);
    const saved = (await put.json()) as { data: { label: string }[] };
    expect(saved.data.map((s) => s.label)).toEqual(["Backlog", "In Progress", "Done", "Parked"]);

    const bad = await app.request("/api/task-states", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ states: [{ label: "x", color: "nope" }] }),
    });
    expect(bad.status).toBe(400);
  });
});
