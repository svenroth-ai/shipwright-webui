/*
 * FR-01.04.AC08 - the live status pill beside a pull request link on the Mission tab
 * (restored by iterate-2026-12-17-lost-controls). Without the fix neither host
 * shows a status and the component does not exist.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getPrStatus = vi.fn();
vi.mock("../../../lib/prStatusApi", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../lib/prStatusApi")>()),
  getPrStatus: (url: string) => getPrStatus(url),
}));

import type { CommitArtifact } from "../../../lib/missionContextApi";
import { MissionArtifactBody } from "./MissionArtifactBody";
import { MissionPrStatus } from "./MissionPrStatus";
import { RunResultCard } from "./RunResultCard";

const URL_OK = "https://github.com/o/r/pull/7";

let lastClient: QueryClient;
function wrap(node: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  lastClient = qc;
  return render(<QueryClientProvider client={qc}>{node}</QueryClientProvider>);
}

describe("MissionPrStatus", () => {
  beforeEach(() => getPrStatus.mockReset());

  // @covers FR-01.04
  it.each([
    ["open", "Open", "warn"],
    ["merged", "Merged", "ok"],
    ["closed", "Closed", "err"],
    ["draft", "Draft", "none"],
  ])("shows %s as the pill %s", async (state, label, status) => {
    getPrStatus.mockResolvedValue({ state, merged: state === "merged" });
    wrap(<MissionPrStatus prUrl={URL_OK} />);
    const pill = await screen.findByTestId(`mission-pr-status-${state}`);
    expect(pill).toHaveTextContent(label);
    expect(pill).toHaveAttribute("data-status", status);
    expect(pill).toHaveAccessibleName(`Pull request status on GitHub: ${label}`);
  });

  // @covers FR-01.04
  it("shows no pill when the state is unknown or the request fails (after the lookup has settled)", async () => {
    getPrStatus.mockResolvedValueOnce({ state: "unknown", merged: false });
    const first = wrap(<MissionPrStatus prUrl={URL_OK} />);
    await waitFor(() => expect(lastClient.getQueryState(["pr-status", URL_OK])?.status).toBe("success"));
    expect(first.container.querySelector(".mc-pr-status")).toBeNull();
    first.unmount();
    getPrStatus.mockRejectedValueOnce(new Error("offline"));
    const second = wrap(<MissionPrStatus prUrl={URL_OK} />);
    await waitFor(() => expect(lastClient.getQueryState(["pr-status", URL_OK])?.status).toBe("error"));
    expect(second.container.querySelector(".mc-pr-status")).toBeNull();
  });

  // @covers FR-01.04
  it("removes a pill that was shown when a later lookup fails", async () => {
    getPrStatus.mockResolvedValueOnce({ state: "open", merged: false });
    const view = wrap(<MissionPrStatus prUrl={URL_OK} />);
    expect(await screen.findByTestId("mission-pr-status-open")).toBeInTheDocument();
    getPrStatus.mockRejectedValueOnce(new Error("offline"));
    await lastClient.refetchQueries({ queryKey: ["pr-status", URL_OK] });
    await waitFor(() => expect(view.container.querySelector(".mc-pr-status")).toBeNull());
  });

  // @covers FR-01.04
  it("never asks the server about a URL that is not a GitHub pull request over https", async () => {
    for (const bad of ["http://github.com/o/r/pull/7", "https://example.com/o/r/pull/7", "https://github.com/o/r/pull/0", "javascript:alert(1)", "", null, undefined]) {
      wrap(<MissionPrStatus prUrl={bad} />).unmount();
    }
    await new Promise((r) => setTimeout(r, 0)); // a deferred fetch would show up by now
    expect(getPrStatus).not.toHaveBeenCalled();
  });

});

const COMMIT: CommitArtifact = {
  kind: "commit", label: "Delivery", state: "available", summary: null, receipt: null,
  detail: { type: "commit", commit: "abc1234", message: "feat: x", prNumber: 7, prUrl: URL_OK, merge: "pending" },
};

describe("Mission PR links carry the live status", () => {
  beforeEach(() => getPrStatus.mockReset());

  // @covers FR-01.04
  it("the artifact panel's Pull request row shows the pill after the link", async () => {
    getPrStatus.mockResolvedValue({ state: "open", merged: false });
    wrap(<MissionArtifactBody taskId="t" artifact={COMMIT} />);
    expect(screen.getByRole("link", { name: "#7" })).toHaveAttribute("href", URL_OK);
    expect(await screen.findByTestId("mission-pr-status-open")).toBeInTheDocument();
  });

  // @covers FR-01.04
  it("the run-result delivery row shows the pill next to the PR number", async () => {
    getPrStatus.mockResolvedValue({ state: "closed", merged: false });
    wrap(
      <RunResultCard rows={[]} delivery={{ kind: "delivery", text: "Done.", commands: [], artifact: "commit" }} commitArtifact={COMMIT} />,
    );
    expect(await screen.findByTestId("mission-pr-status-closed")).toBeInTheDocument();
  });

  // @covers FR-01.04
  it("the live status stands beside the recorded delivery state and does not replace it", async () => {
    getPrStatus.mockResolvedValue({ state: "merged", merged: true });
    wrap(
      <RunResultCard rows={[]} delivery={{ kind: "delivery", text: "Done.", commands: [], artifact: "commit" }} commitArtifact={COMMIT} />,
    );
    expect(await screen.findByTestId("mission-pr-status-merged")).toBeInTheDocument();
    expect(screen.getByTestId("run-result-delivery")).toHaveTextContent(/pending merge/i);
  });
});
