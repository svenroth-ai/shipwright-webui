import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, describe, expect, it, vi } from "vitest";

import { blockDigest } from "../../lib/orgBlockDigest";
import { OriginalObservationView } from "./OriginalObservationView";
import { AssistantObservationStatus } from "./assistant/AssistantObservationStatus";

const entry = { leadId: "planner", timestamp: "2026-12-15T10:01:00.000Z", block: "", body: "", evidence: null };
afterEach(() => vi.unstubAllGlobals());

describe("original observation", () => {
  it("distinguishes an assistant result from the operator's own words", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ available: true, observation: {
      text: "Generated summary", source: "claude", provenance: "work-outcome", truncated: true,
    } })));
    render(<OriginalObservationView entry={entry} quote={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Check original" }));
    expect(await screen.findByText("Original assistant result · Claude")).toBeVisible();
    expect(screen.getByText("Assistant result was shortened.")).toBeVisible();
    expect(screen.queryByText(/operator/i)).toBeNull();
  });

  it("clears the displayed original on recheck and keeps recorded quotes and assistant context distinct", async () => {
    let revoked: (value: Response) => void = () => {};
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ available: true, observation: {
        text: "Operator words", source: "codex", project: "Briefings", context: "<script>Prior assistant text</script>", contextTruncated: true,
      } }))
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { revoked = resolve; }));
    vi.stubGlobal("fetch", fetch);
    const { container } = render(<OriginalObservationView entry={entry} quote="Recorded quote" />);
    expect(fetch).not.toHaveBeenCalled();
    const checkOriginal = screen.getByRole("button", { name: "Check original" });
    expect(checkOriginal).toHaveClass("btn-outline");
    fireEvent.click(checkOriginal);
    expect(await screen.findByText("Operator words")).toBeVisible();
    expect(screen.getByText("Original operator text · Codex")).toBeVisible();
    expect(screen.getByText("Preceding assistant context (untrusted)")).toBeVisible();
    expect(screen.getByText("<script>Prior assistant text</script>")).toBeVisible();
    expect(container.querySelector("script")).toBeNull();
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe("/api/org/decisions/observation-evidence");
    expect(JSON.parse(options.body)).toEqual({ leadId: entry.leadId, timestamp: entry.timestamp, digest: blockDigest(entry.block) });
    expect(options.cache).toBe("no-store");
    const recheck = screen.getByRole("button", { name: "Check again" });
    expect(recheck).toHaveClass("btn-outline");
    fireEvent.click(recheck);
    expect(screen.queryByText("Operator words")).toBeNull();
    expect(screen.queryByText("<script>Prior assistant text</script>")).toBeNull();
    revoked(Response.json({ available: false }));
    expect(await screen.findByText("Original evidence unavailable.")).toBeVisible();
    expect(screen.getByText("Recorded quote")).toBeVisible();
    expect(screen.getByRole("button", { name: "Try again" })).toHaveClass("btn-outline");
  });

  it("aborts an outstanding lookup when hidden and makes a new request when opened again", async () => {
    let resolveLate: (value: Response) => void = () => {};
    const fetch = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>((resolve) => { resolveLate = resolve; }))
      .mockResolvedValueOnce(Response.json({ available: false }));
    vi.stubGlobal("fetch", fetch);
    render(<OriginalObservationView entry={entry} quote={null} />);
    fireEvent.click(screen.getByRole("button", { name: "Check original" }));
    fireEvent.click(screen.getByRole("button", { name: "Hide original" }));
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Check original" }));
    resolveLate(Response.json({ available: true, observation: { text: "Late original" } }));
    expect(await screen.findByText("Original evidence unavailable.")).toBeVisible();
    expect(screen.queryByText("Late original")).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe("observation source status", () => {
  // @covers FR-01.38
  it("shows source-specific counts and distinguishes a failed refresh from an empty status", async () => {
    const date = "2026-12-15T10:00:00.000Z";
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({
        claude: { lastAttemptAt: date, lastSuccessAt: date, pending: 0, excluded: 1, problem: "capacity_reached" },
        codex: { lastAttemptAt: date, lastSuccessAt: null, pending: null, excluded: null, problem: "read_failed" },
        historical: { claude: { queued: 2, working: 1, ready: 1, incomplete: 0, unavailable: 1 }, codex: null },
        sessions: [{ client: "claude", label: "Architecture handover · 56789abc", state: "unavailable", lastAttemptAt: date }],
      }))
      .mockResolvedValueOnce(Response.json({ claude: null, codex: null }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }));
    vi.stubGlobal("fetch", fetch);
    const client = new QueryClient();
    render(<QueryClientProvider client={client}><AssistantObservationStatus id="planner" /></QueryClientProvider>);
    const claude = (await screen.findByRole("heading", { name: "Claude" })).parentElement!;
    const codex = screen.getByRole("heading", { name: "Codex" }).parentElement!;
    expect(within(claude).getByText("Intake paused at capacity")).toBeVisible();
    expect(within(claude).queryByText("Pending")).toBeNull();
    expect(screen.getByText("Historical intake · 2 waiting to scan, 1 in progress, 1 caught up, 1 unavailable")).toBeVisible();
    expect(screen.queryByText("Architecture handover · 56789abc")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show details", expanded: false }));
    expect(screen.getByRole("button", { name: "Hide details", expanded: true })).toBeVisible();
    expect(within(claude).getByText("0")).toBeVisible();
    expect(screen.getByText("Architecture handover · 56789abc").closest("li")).toHaveTextContent("unavailable");
    expect(within(codex).getByText("Could not read source")).toBeVisible();
    expect(within(codex).queryByText("0")).toBeNull();
    // the sources sit in padded panel forms and the refresh is the shared outline button.
    expect(claude.parentElement).toHaveClass("org-form");
    expect(screen.getByRole("button", { name: "Refresh sources" })).toHaveClass("btn-row-level");
    fireEvent.click(screen.getByRole("button", { name: "Refresh sources" }));
    await waitFor(() => expect(screen.getAllByText("Status unknown")).toHaveLength(2));
    fireEvent.click(screen.getByRole("button", { name: "Refresh sources" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load observation status.");
    expect(screen.queryByText("Status unknown")).toBeNull();
    client.clear();
  });
});
