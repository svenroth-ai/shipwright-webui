/*
 * ReminderEngineStatus — a missing reminder tool is said quietly in Settings
 * (standalone WebUI), never as an alert; nothing at all while reminders work.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";

import { REMINDERS_KEY } from "../../hooks/useReminders";
import { server } from "../../test/mocks/server";
import { ReminderEngineStatus } from "./ReminderEngineStatus";

afterEach(() => cleanup());

let lastClient: QueryClient;
/** Wait until the due answer has ARRIVED (not just been requested), so an absent line is a real result. */
const settled = () => waitFor(() => expect(lastClient.getQueryState(REMINDERS_KEY)?.status).toBe("success"));

const notInstalled = { projectId: "a", state: "engine-unavailable", notInstalled: true, reason: "The reminder engine isn't installed.", repairCommand: "npx @svenroth-ai/shipwright@latest" };

function wrap() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  lastClient = qc;
  return render(
    <QueryClientProvider client={qc}>
      <ReminderEngineStatus />
    </QueryClientProvider>,
  );
}

// @covers FR-01.76
describe("ReminderEngineStatus", () => {
  it("says quietly that reminders aren't set up, with the install command, and can check again", async () => {
    const asked: (string | null)[] = [];
    server.use(http.get("/api/reminders/due", ({ request }) => { asked.push(new URL(request.url).searchParams.get("fresh")); return HttpResponse.json({ projects: [notInstalled] }); }));
    wrap();
    const line = await screen.findByTestId("reminder-engine-not-installed");
    expect(line).toHaveTextContent("Reminders aren’t set up on this machine");
    expect(line).toHaveTextContent("npx @svenroth-ai/shipwright@latest");
    expect(line).not.toHaveAttribute("role", "alert");
    await userEvent.click(screen.getByTestId("reminder-engine-recheck"));
    await expect.poll(() => asked).toEqual([null, "1"]);
  });

  it.each([
    ["a real failure (the Inbox names it)", [{ projectId: "a", state: "failed", reason: "boom" }]],
    ["one project not installed next to a readable one", [notInstalled, { projectId: "b", state: "ok", items: [] }]],
  ])("renders nothing for %s", async (_name, projects) => {
    server.use(http.get("/api/reminders/due", () => HttpResponse.json({ projects })));
    wrap();
    await settled();
    expect(screen.queryByTestId("reminder-engine-not-installed")).toBeNull();
  });
});
