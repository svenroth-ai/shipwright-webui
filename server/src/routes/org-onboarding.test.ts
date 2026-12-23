import { describe, expect, it } from "vitest";
import { ok, post, SAME_ORIGIN, setup } from "./org-assistant-wizard.fixtures.js";

const base = "/api/org/assistants";
const record = { name: "Observer", observationSources: { claude: { mode: "none" }, codex: { mode: "none" } } };
const browserRead = { headers: { "sec-fetch-site": "same-origin" } };

describe("organisation onboarding and daemon control", () => {
  it("skips setup checks and project enumeration when the shell has no organisation config", async () => { // @covers FR-01.71
    const { app, runCli } = setup({ leadwrightCheckoutRoot: undefined, setupAccess: async () => true,
      setupProjects: () => { throw new Error("navigation must not list projects"); } });
    const response = await app.request(base + "/setup-presence", browserRead);
    expect(await response.json()).toEqual({ ready: false });
    expect(runCli).not.toHaveBeenCalled();
  });

  it("previews only the supplied read permissions on a verified operator request", async () => { // @covers FR-01.71
    const { app, runOperatorCli } = setup();
    const route = base + "/watcher-sources";
    const folder = "C:/sync/Studio";
    const session = "12345678-1234-4123-8123-123456789abc";
    const selection = { session, readRoots: [folder], protectedReadRoots: [folder] };
    expect((await app.request(route, post(selection, { ...SAME_ORIGIN, origin: "https://foreign.example" }))).status).toBe(403);
    expect((await app.request(route, post({ ...selection, readRoots: [] }))).status).toBe(400);
    expect(runOperatorCli).not.toHaveBeenCalled();
    runOperatorCli.mockResolvedValue(ok({ projects: [folder], protectedProjects: [folder], incomplete: false, codex: [],
      claude: [{ sessionId: session, project: folder, at: "2026-12-20", title: "Release checklist", rawTranscript: "private" }] }));
    expect(await (await app.request(route, post(selection))).json()).toEqual({
      projects: [folder], protectedProjects: [folder], incomplete: false, codex: [],
      claude: [{ sessionId: session, project: folder, at: "2026-12-20", title: "Release checklist" }],
    });
    expect(runOperatorCli).toHaveBeenCalledExactlyOnceWith("C:/lw", ["observation", "watcher-sources", session], expect.objectContaining({
      requiredCommandUsage: "observation watcher-sources --stdin", input: { record: { readRoots: [folder], protectedReadRoots: [folder] } },
    }));
    runOperatorCli.mockResolvedValue({ kind: "transport_failed", code: "not_run", reason: "private", outcomeUnknown: false });
    expect((await app.request(route, post(selection))).status).toBe(503);
  });

  // @covers FR-01.73
  it("submits explicit registered and unregistered projects with the server's fixed setup settings", async () => {
    const { app, runCli } = setup({ setupPort: 5173, setupProjects: () => [{ id: "allowed", name: "Allowed", path: "C:/project" }] });
    runCli.mockResolvedValue(ok({ setup: "ready", findings: [], operatorSecret: "discarded" }));
    const input = { projectIds: ["allowed"], projectFolders: ["C:/project", "C:/work/shipwright"], skillRoots: [], syncRoots: ["C:/sync"] };
    const remote = await app.request(base + "/onboarding", post(input, { ...SAME_ORIGIN, "sec-fetch-site": "same-site" }));
    expect(remote.status).toBe(403);
    expect((await app.request(base + "/onboarding", post({ ...input, projectIds: ["invented"] }))).status).toBe(400);
    expect(runCli).not.toHaveBeenCalled();
    const response = await app.request(base + "/onboarding", post({ ...input, port: 9, command: "discarded" }));
    expect(await response.json()).toEqual({ setup: "ready", findings: [] });
    expect(runCli).toHaveBeenCalledWith("C:/lw", ["setup", "init"], expect.objectContaining({
      timeoutMs: 120_000,
      input: { setup: { port: 5173, ipv6: false, sdkSessionsPath: "C:/data/sdk-sessions.json",
        skillRoots: [], syncRoots: ["C:/sync"], readableProjects: ["C:/project", "C:/work/shipwright"] } },
    }));
  });

  // @covers FR-01.73
  it("adds only explicit folders, deduplicates exact selections, and publishes only the setup outcome", async () => {
    const { app, runCli, runOperatorCli } = setup({ setupPort: 5173,
      setupProjects: () => [{ id: "known", name: "Known", path: "C:/known" }] });
    runCli.mockResolvedValueOnce(ok({ setup: "ready", findings: [], observerSkill: "C:/private", operatorSecret: "private" }));
    const response = await app.request(base + "/onboarding/extend", post({
      projectIds: ["known", "known"], projectFolders: ["C:/known", "C:/unregistered"], skillRoots: ["/tmp/skills", "/tmp/skills"],
    }));
    expect(await response.json()).toEqual({ setup: "ready", findings: [] });
    expect(runCli).toHaveBeenCalledExactlyOnceWith("C:/lw", ["setup", "extend"], expect.objectContaining({
      leadsRoot: "C:/leads-test", timeoutMs: 120_000,
      input: { setup: { skillRoots: ["/tmp/skills"], readableProjects: ["C:/known", "C:/unregistered"] } },
    }));
    expect(runOperatorCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("refuses invalid folder additions before invoking Leadwright", async () => {
    const { app, runCli } = setup({ setupPort: 5173 });
    const path = base + "/onboarding/extend";
    const valid = { projectIds: [], skillRoots: ["C:/skills"] };
    for (const input of [null, { ...valid, skillRoots: [] }, { ...valid, projectIds: ["unknown"] },
      { ...valid, syncRoots: ["C:/cloud"] }, { ...valid, skillRoots: ["relative"] },
      { ...valid, projectFolders: ["//server/share"] }, { ...valid, projectFolders: ["/tmp/../root"] },
      { ...valid, projectFolders: ["/tmp/\u0000"] }, { ...valid, projectFolders: Array.from({ length: 33 }, (_, i) => "/tmp/" + i) }]) {
      expect((await app.request(path, post(input))).status).toBe(400);
    }
    expect(runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("requires local operator origin and explicit browser intent to add folders", async () => {
    const local = setup({ setupPort: 5173 });
    const remote = setup({ setupPort: 5173, honoHost: "100.64.0.1" });
    const wrongPort = setup({ setupPort: 9999 });
    const path = base + "/onboarding/extend";
    const valid = { projectIds: [], skillRoots: ["C:/skills"] };
    expect((await local.router.request(path, post(valid))).status).toBe(403);
    expect((await local.app.request(path, post(valid, { ...SAME_ORIGIN, "sec-fetch-site": "same-site" }))).status).toBe(403);
    expect((await local.app.request(path, post(valid, { ...SAME_ORIGIN, origin: "https://foreign.example" }))).status).toBe(403);
    expect((await remote.app.request(path, post(valid))).status).toBe(403);
    expect((await wrongPort.app.request(path, post(valid))).status).toBe(403);
    for (const fixture of [local, remote, wrongPort]) expect(fixture.runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("reports domain refusal and unknown outcomes without leaking CLI details", async () => {
    const { app, runCli } = setup({ setupPort: 5173 });
    runCli.mockResolvedValueOnce(ok({ setup: "blocked", findings: ["setup-folders", "C:/private dir"], diagnostics: "private" }))
      .mockResolvedValueOnce(ok({ setup: "missing", findings: [] }))
      .mockResolvedValueOnce({ kind: "transport_failed", code: "not_run", reason: "private", outcomeUnknown: true });
    const paths = ["setup-folders", "daemon-config", "setup-call-failed"];
    for (const finding of paths) {
      const response = await app.request(base + "/onboarding/extend", post({ projectIds: [], skillRoots: ["C:/skills"] }));
      expect(await response.json()).toEqual({ setup: "blocked", findings: [finding] });
    }
  });

  // @covers FR-01.73
  it("requires local-only confirmation, refuses global exceptions and checks folders without session data", async () => {
    const { app, runCli, runOperatorCli } = setup({ setupPort: 5173 });
    const input = { projectIds: [], skillRoots: [], syncRoots: [] };
    expect((await app.request(base + "/onboarding", post(input))).status).toBe(400);
    expect((await app.request(base + "/onboarding", post({ ...input, localOnly: true, syncFolderApprovals: ["C:/sync/p"] }))).status).toBe(400);
    expect(runCli).not.toHaveBeenCalled();
    runCli.mockResolvedValueOnce(ok({ setup: "ready", findings: [] }));
    expect((await app.request(base + "/onboarding", post({ ...input, localOnly: true }))).status).toBe(200);
    expect(runCli).toHaveBeenCalledWith("C:/lw", ["setup", "init"], expect.objectContaining({
      input: { setup: expect.objectContaining({ localOnly: true, syncRoots: [] }) },
    }));
    runOperatorCli.mockResolvedValueOnce(ok({ folderAccess: "protected", sessionId: "must-not-leave-cli" }));
    const checked = await app.request(base + "/read-folder-check", post({ folder: "C:/sync/p" }));
    expect(await checked.json()).toEqual({ access: "protected" });
    expect(runOperatorCli).toHaveBeenLastCalledWith("C:/lw", ["observation", "sources", "--folder", "C:/sync/p"], expect.anything());
  });

  // @covers FR-01.73
  it("reports an unconfirmed setup and reads the actual setup status afterwards", async () => {
    const { app, runCli } = setup({ setupPort: 5173 });
    runCli.mockResolvedValueOnce({ kind: "transport_failed", code: "not_run", reason: "synthetic deadline", outcomeUnknown: true })
      .mockResolvedValueOnce(ok({ setup: "ready", findings: [] }));
    const input = { projectIds: [], skillRoots: [], syncRoots: ["C:/sync"] };
    expect(await (await app.request(base + "/onboarding", post(input))).json()).toEqual({ setup: "blocked", findings: ["setup-call-failed"] });
    expect(await (await app.request(base + "/onboarding", browserRead)).json()).toMatchObject({ setup: "ready", findings: [] });
    expect(runCli).toHaveBeenLastCalledWith("C:/lw", ["setup", "status"], expect.objectContaining({ timeoutMs: 45_000 }));
  });

  // @covers FR-01.73
  it("starts after a confirmed save and preserves a confirmed save if the start outcome is unknown", async () => {
    const { app, runOperatorCli } = setup();
    const created = ok({ id: "observer", assistant: { name: "Observer", status: "active", stage: "watches" } });
    runOperatorCli.mockResolvedValueOnce(ok({ id: "different", assistant: {} }));
    expect((await app.request(base, post({ id: "observer", record, startDaemon: true }))).status).toBe(502);
    expect(runOperatorCli).toHaveBeenCalledTimes(1);
    runOperatorCli.mockResolvedValueOnce(created).mockRejectedValueOnce(new Error("lost transport"));
    const response = await app.request(base, post({ id: "observer", record, startDaemon: true }));
    expect(await response.json()).toMatchObject({ id: "observer", daemon: { status: "unknown" } });
    expect(runOperatorCli.mock.calls.map(([, args]) => args)).toEqual([["state", "create", "observer"], ["state", "create", "observer"], ["daemon", "start"]]);
  });

  it("uses the watcher contract and refuses a response with a different stage before attempting daemon start", async () => { // @covers FR-01.71
    const { app, runOperatorCli } = setup();
    const id = "release-watcher";
    const input = { id, record: { ...record, watcherFocus: "Release reviews" }, watcher: true, startDaemon: true };
    runOperatorCli.mockResolvedValueOnce(ok({ id, assistant: { name: "Release watcher", status: "active", stage: "proposes" } }))
      .mockResolvedValueOnce(ok({ id, assistant: { name: "Release watcher", status: "active", stage: "watches" } }))
      .mockResolvedValueOnce(ok({ status: "running" }));
    expect((await app.request(base, post(input))).status).toBe(502);
    expect(runOperatorCli).toHaveBeenCalledExactlyOnceWith("C:/lw", ["state", "create-watcher", id], expect.objectContaining({
      requiredCommandUsage: "state create-watcher <id> --stdin", input: { record: input.record },
    }));
    expect(await (await app.request(base, post(input))).json()).toMatchObject({ id, stage: "watches", daemon: { status: "running" } });
    expect(runOperatorCli.mock.calls.map(([, args]) => args)).toEqual([
      ["state", "create-watcher", id], ["state", "create-watcher", id], ["daemon", "start"],
    ]);
  });

  // @covers FR-01.73
  it("requires an explicit stop confirmation and projects only daemon status", async () => {
    const { app, runOperatorCli, runCli } = setup();
    runCli.mockResolvedValueOnce(ok({ status: "stopped", startFailed: true })).mockResolvedValueOnce(ok({ status: "stale" }));
    expect(await (await app.request(base + "/daemon")).json()).toEqual({ status: "stopped", startFailed: true });
    expect(await (await app.request(base + "/daemon")).json()).toEqual({ status: "unknown" });
    expect((await app.request(base + "/daemon/start", post({ command: "denied" }))).status).toBe(400);
    expect((await app.request(base + "/daemon/stop", post({ confirm: false }))).status).toBe(400);
    expect(runOperatorCli).not.toHaveBeenCalled();
    runOperatorCli.mockResolvedValueOnce(ok({ command: "daemon stop", status: "unknown", transition: "stopping", pid: 42 }));
    const response = await app.request(base + "/daemon/stop", post({ confirm: true }));
    expect(await response.json()).toEqual({ status: "unknown", transition: "stopping" });
  });

  // @covers FR-01.73
  it("reveals setup findings and project choices only on an authorized connection", async () => {
    const configured = setup({ setupPort: 5173, setupProjects: () => [{ id: "sample", name: "Sample", path: "C:/sample" }] });
    configured.runCli.mockResolvedValueOnce(ok({ setup: "missing", findings: ["daemon-config", "unsafe detail"], observerSkill: "C:/observer" }));
    expect(await (await configured.app.request(base + "/onboarding", browserRead)).json()).toEqual({
      setup: "missing", findings: ["daemon-config"], observerSkill: "C:/observer", canSetup: true, projects: [{ id: "sample", name: "Sample" }],
    });
    const remote = setup({ honoHost: "100.64.0.1", setupPort: 5173 });
    expect(await (await remote.app.request(base + "/onboarding", browserRead)).json()).toEqual({
      setup: "blocked", findings: ["setup-access-required"], canSetup: false, projects: [],
    });
    expect((await remote.app.request(base + "/onboarding", post({}))).status).toBe(403);
    expect(remote.runCli).not.toHaveBeenCalled();
  });

  // @covers FR-01.73
  it("passes exact session lookup to the scoped catalogue and strips rows outside the returned projects", async () => {
    const { app, runOperatorCli } = setup();
    const session = "12345678-1234-4123-8123-123456789abc";
    const project = "C:/sample";
    const at = "2026-12-16";
    const codex = { threadId: session, rollout: "sessions/test.jsonl", at, project };
    expect((await app.request(base + "/observation-sources?session=bad", browserRead)).status).toBe(400);
    expect((await app.request(base + "/observation-sources", browserRead)).status).toBe(503);
    runOperatorCli.mockResolvedValueOnce(ok({ projects: [project], codex: [codex, { ...codex, project: "C:/other" }],
      claude: [{ sessionId: session, at, project, private: "discarded" }], incomplete: false }));
    const response = await app.request(base + "/observation-sources?session=" + session, browserRead);
    expect(await response.json()).toEqual({ projects: [project], codex: [codex], claude: [{ sessionId: session, project, at }], incomplete: false });
    expect(runOperatorCli).toHaveBeenLastCalledWith("C:/lw", ["observation", "sources", session], expect.objectContaining({ requiredCommandUsage: "observation sources --stdin" }));
  });

  // @covers FR-01.73
  it("reads archived scopes and checks revision and assistant id when saving", async () => {
    const { app, runCli, runOperatorCli } = setup();
    const scope = base + "/observer/observation-scope";
    const sources = record.observationSources;
    expect((await app.request(base + "/you/observation-scope", browserRead)).status).toBe(400);
    expect((await app.request(scope, browserRead)).status).toBe(503);
    runCli.mockResolvedValueOnce(ok({ id: "observer", assistant: { rev: 3, status: "archived", observationSources: sources } }));
    expect(await (await app.request(scope, browserRead)).json()).toEqual({ rev: 3, sources, editable: false });
    expect((await app.request(scope, post({ rev: 0, sources }))).status).toBe(400);
    expect((await app.request(scope, post({ rev: 3, sources }))).status).toBe(502);
    runOperatorCli.mockResolvedValueOnce({ kind: "refused", exit: "validation", reply: { error: { message: "private" } } });
    const rejected = await app.request(scope, post({ rev: 3, sources }));
    expect(rejected.status).toBe(400);
    expect(await rejected.json()).toEqual({ error: "observation_scope_validation" });
    runOperatorCli.mockResolvedValueOnce(ok({ id: "observer" }));
    expect(await (await app.request(scope, post({ rev: 3, sources }))).json()).toEqual({ saved: true });
    expect(runOperatorCli).toHaveBeenLastCalledWith("C:/lw", ["state", "update", "observer", "--if-match", "3", "--group", "observation"],
      expect.objectContaining({ input: { change: { observationSources: sources } } }));
  });
});
