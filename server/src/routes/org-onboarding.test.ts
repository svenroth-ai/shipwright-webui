import { describe, expect, it } from "vitest";
import { ok, post, SAME_ORIGIN, setup } from "./org-assistant-wizard.fixtures.js";

const base = "/api/org/assistants";
const record = { name: "Observer", observationSources: { claude: { mode: "none" }, codex: { mode: "none" } } };

describe("organisation onboarding and daemon control", () => {
  // @covers FR-01.73
  it("submits only selected registered projects with the server's fixed setup settings", async () => {
    const { app, runCli } = setup({ setupPort: 5173, setupProjects: () => [{ id: "allowed", name: "Allowed", path: "C:/project" }] });
    runCli.mockResolvedValue(ok({ setup: "ready", findings: [], operatorSecret: "discarded" }));
    const input = { projectIds: ["allowed"], skillRoots: [], syncRoots: ["C:/sync"], syncFolderApprovals: [] };
    const remote = await app.request(base + "/onboarding", post(input, { ...SAME_ORIGIN, "sec-fetch-site": "same-site" }));
    expect(remote.status).toBe(403);
    expect((await app.request(base + "/onboarding", post({ ...input, projectIds: ["invented"] }))).status).toBe(400);
    expect(runCli).not.toHaveBeenCalled();
    const response = await app.request(base + "/onboarding", post({ ...input, port: 9, command: "discarded" }));
    expect(await response.json()).toEqual({ setup: "ready", findings: [] });
    expect(runCli).toHaveBeenCalledWith("C:/lw", ["setup", "init"], expect.objectContaining({
      input: { setup: { port: 5173, ipv6: false, sdkSessionsPath: "C:/data/sdk-sessions.json",
        skillRoots: [], syncRoots: ["C:/sync"], syncFolderApprovals: [], readableProjects: ["C:/project"] } },
    }));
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

  // @covers FR-01.73
  it("requires an explicit stop confirmation and projects only daemon status", async () => {
    const { app, runOperatorCli } = setup();
    expect((await app.request(base + "/daemon/stop", post({ confirm: false }))).status).toBe(400);
    expect(runOperatorCli).not.toHaveBeenCalled();
    runOperatorCli.mockResolvedValueOnce(ok({ command: "daemon stop", status: "unknown", transition: "stopping", pid: 42 }));
    const response = await app.request(base + "/daemon/stop", post({ confirm: true }));
    expect(await response.json()).toEqual({ status: "unknown", transition: "stopping" });
  });
});
