/*
 * "Try again" on the reminder banner asks the server past a failure it still
 * holds (`?fresh=1`); the ordinary reads before and after do not.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";

import { REMINDERS_KEY } from "../../hooks/useReminders";
import { server } from "../../test/mocks/server";
import { useInboxReminders } from "./useInboxReminders";

afterEach(() => cleanup());

describe("useInboxReminders refetch", () => {
  it("asks for a fresh read once, and the next read is an ordinary one again", async () => {
    const asked: (string | null)[] = [];
    server.use(http.get("/api/reminders/due", ({ request }) => {
      asked.push(new URL(request.url).searchParams.get("fresh"));
      return HttpResponse.json({ projects: [{ projectId: "a", state: "failed", reason: "boom" }] });
    }));
    const qc = new QueryClient();
    const { result } = renderHook(() => useInboxReminders(), {
      wrapper: ({ children }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>,
    });
    await waitFor(() => expect(result.current.problems.any).toBe(true));
    act(() => result.current.refetch());
    await waitFor(() => expect(asked).toEqual([null, "1"]));
    await act(() => qc.invalidateQueries({ queryKey: REMINDERS_KEY }));
    expect(asked).toEqual([null, "1", null]);
  });
});
