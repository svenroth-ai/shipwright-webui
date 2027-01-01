/* The upload route of a 2.0 chat: central, also in a shared project, never the working copy. */
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Hono } from "hono";
import { afterEach, describe, expect, it } from "vitest";

import { centralDataDir } from "../core/project-data-dir.js";
import { pasteRootOf } from "./chat-sw.js";
import { harness } from "./chat-test-deps.js";
import { ChatManager } from "./chat-manager.js";
import { createChatRoutes } from "./routes.js";

const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const folders: string[] = [];
afterEach(() => { while (folders.length) rmSync(folders.pop()!, { recursive: true, force: true }); });

describe("a picture attached in a 2.0 chat of a shared project", () => {
  it("is stored in the central folder and nothing lands in the working copy", async () => {
    const h = harness();
    const worktree = mkdtempSync(path.join(os.tmpdir(), "sw-worktree-"));
    const project = { id: `p${path.basename(worktree).slice(-6)}`, path: worktree, shared: true, settings: { shipwrightVersion: "2.0" as const } };
    const central = centralDataDir(project);
    folders.push(worktree, central, h.cwd);
    const id = `sw:${project.id}:one`;
    h.tasks.set(id, { ...h.tasks.get("t1")!, taskId: id, cwd: worktree });
    const app = new Hono();
    createChatRoutes({ manager: new ChatManager(h.deps), deps: h.deps, guard: async (_c, next) => next(), upgradeWebSocket: (() => async () => undefined) as never, centralRootFor: pasteRootOf(() => project, () => null) })(app);
    const form = new FormData();
    form.append("image", new File([PNG], "a.png", { type: "image/png" }));
    const request = new Request(`http://localhost/api/chat/${id}/paste-image`, { method: "POST", body: form });
    const body = await request.arrayBuffer();
    const res = await app.request(request.url, { method: "POST", body, headers: { "content-type": request.headers.get("content-type")!, "content-length": String(body.byteLength) } });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { path: string }).path.startsWith(central)).toBe(true);
    expect(existsSync(path.join(central, "pastes"))).toBe(true);
    expect(readdirSync(worktree)).toEqual([]);
  });
});
