/*
 * CodexSettingsCard.test.tsx — Codex Light AC1/AC5: the global runtime
 * default and Codex integration Settings controls.
 */
import { afterEach, describe, expect, it } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { http, HttpResponse } from "msw";

import { server } from "../../test/mocks/server";
import { CodexSettingsCard } from "./CodexSettingsCard";
import { ClientsSettingsCard } from "./ClientsSettingsCard";

afterEach(() => cleanup());

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        {/* The runtime choice sits on the Clients card; the Codex card reads what it saves. */}
        <ClientsSettingsCard />
        <CodexSettingsCard />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("CodexSettingsCard", () => {
  it("defaults the runtime toggle to Claude when settings.runtimeDefault is unset", async () => {
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: {} })),
    );
    renderCard();
    await waitFor(() =>
      expect(screen.getByTestId("runtime-claude")).toHaveAttribute("aria-checked", "true"),
    );
  });

  it("reflects a persisted runtimeDefault of codex", async () => {
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: { runtimeDefault: "codex" } })),
    );
    renderCard();
    await waitFor(() =>
      expect(screen.getByTestId("runtime-codex")).toHaveAttribute("aria-checked", "true"),
    );
  });

  it("saves runtimeDefault when the toggle is switched to Codex", async () => {
    const putBodies: Record<string, unknown>[] = [];
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: {} })),
      http.put("/api/settings", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        putBodies.push(body);
        return HttpResponse.json({ data: body });
      }),
    );
    const user = userEvent.setup();
    renderCard();
    await waitFor(() => expect(screen.getByTestId("runtime-toggle")).toBeInTheDocument());
    await user.click(screen.getByTestId("runtime-codex"));
    await waitFor(() => expect(putBodies).toContainEqual({ runtimeDefault: "codex" }));
  });

  it("defaults availability to 'both' and integration mode to 'light' when unset", async () => {
    server.use(http.get("/api/settings", () => HttpResponse.json({ data: {} })));
    renderCard();
    await waitFor(() =>
      expect((screen.getByTestId("settings-codex-availability-select") as HTMLSelectElement).value).toBe(
        "both",
      ),
    );
    expect((screen.getByTestId("settings-codex-integration-mode-select") as HTMLSelectElement).value).toBe(
      "light",
    );
  });

  it("saves codexAvailability when changed", async () => {
    const putBodies: Record<string, unknown>[] = [];
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: {} })),
      http.put("/api/settings", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        putBodies.push(body);
        return HttpResponse.json({ data: body });
      }),
    );
    const user = userEvent.setup();
    renderCard();
    const select = await screen.findByTestId("settings-codex-availability-select");
    await user.selectOptions(select, "codex_only");
    await waitFor(() => expect(putBodies).toContainEqual({ codexAvailability: "codex_only" }));
  });

  it("hides the RuntimeToggle entirely when availability is not 'both' — no choice, no bar (iterate-2026-09-26-runtime-badge-and-leads-gate)", async () => {
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: { codexAvailability: "codex_only" } })),
    );
    renderCard();
    await waitFor(() =>
      expect(
        (screen.getByTestId("settings-codex-availability-select") as HTMLSelectElement).value,
      ).toBe("codex_only"),
    );
    expect(screen.queryByTestId("runtime-toggle-fixed")).not.toBeInTheDocument();
    expect(screen.queryByTestId("runtime-toggle")).not.toBeInTheDocument();
  });

  it("shows the Codex Light limitation hint in Settings when Light is active and Codex is reachable", async () => {
    server.use(http.get("/api/settings", () => HttpResponse.json({ data: {} })));
    renderCard();
    await waitFor(() =>
      expect(screen.getByTestId("settings-codex-light-limitation-hint")).toBeInTheDocument(),
    );
    expect(screen.getByTestId("settings-codex-light-limitation-hint")).toHaveTextContent(
      "The Codex mode doesn't support campaign or multi-phase pipeline launches yet. Use Claude or Codex over Codextender for those.",
    );
  });

  it("recommends only Codex (not Claude) in the limitation hint when availability is 'codex_only' — Claude isn't an option there (local PR-review preflight finding)", async () => {
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: { codexAvailability: "codex_only" } })),
    );
    renderCard();
    // Assert the FINAL text directly (not presence-then-text): before the
    // settings fetch resolves, availability defaults optimistically to
    // "both", which would also render the hint — just with the wrong
    // wording — and a separate toBeInTheDocument() check can pass on
    // that transient first paint.
    await waitFor(() =>
      expect(screen.getByTestId("settings-codex-light-limitation-hint")).toHaveTextContent(
        "The Codex mode doesn't support campaign or multi-phase pipeline launches yet. Use Codex over Codextender for those.",
      ),
    );
  });

  it("hides the Codex Light limitation hint when availability is 'claude_only'", async () => {
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: { codexAvailability: "claude_only" } })),
    );
    renderCard();
    await waitFor(() =>
      expect(
        (screen.getByTestId("settings-codex-availability-select") as HTMLSelectElement).value,
      ).toBe("claude_only"),
    );
    expect(screen.queryByTestId("settings-codex-light-limitation-hint")).not.toBeInTheDocument();
  });

  // @covers FR-01.38
  it("hides the default model row when availability is 'claude_only'", async () => {
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: { codexAvailability: "claude_only" } })),
    );
    renderCard();
    await waitFor(() =>
      expect(screen.queryByTestId("settings-codex-default-model")).not.toBeInTheDocument(),
    );
    expect(screen.queryByTestId("settings-codex-integration-mode")).not.toBeInTheDocument();
    expect(screen.getByTestId("settings-codex")).toHaveTextContent(
      "Codex is switched off. Switch it on under Clients.",
    );
    expect(screen.getByRole("link", { name: "Clients" })).toHaveAttribute("href", "/settings/clients");
  });

  // @covers FR-01.38
  it("shows no switched-off line while the card has rows", async () => {
    server.use(http.get("/api/settings", () => HttpResponse.json({ data: {} })));
    renderCard();
    await screen.findByTestId("settings-codex-default-model");
    expect(screen.getByTestId("settings-codex")).not.toHaveTextContent("Codex is switched off");
  });

  // @covers FR-01.38
  it("offers the mode as 'Codex', never 'Codex Light', and keeps the runtime choice off the Codex card", async () => {
    server.use(http.get("/api/settings", () => HttpResponse.json({ data: {} })));
    renderCard();
    const mode = (await screen.findByTestId("settings-codex-integration-mode-select")) as HTMLSelectElement;
    expect(Array.from(mode.options).map((o) => o.textContent)).toEqual(["Codex", "Codextender"]);
    expect(screen.getByTestId("settings-codex")).not.toHaveTextContent("Codex Light");
    expect(screen.getByTestId("settings-codex")).not.toContainElement(screen.getByTestId("settings-codex-availability"));
    expect(screen.getByTestId("settings-clients")).toContainElement(screen.getByTestId("settings-codex-availability"));
  });

  // @covers FR-01.38
  it("stores a chosen Codex default model and clears it again with Codex's default", async () => {
    let stored: Record<string, unknown> = {};
    const putBodies: Record<string, unknown>[] = [];
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: stored })),
      http.put("/api/settings", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        putBodies.push(body);
        stored = { ...stored, ...body };
        return HttpResponse.json({ data: stored });
      }),
      http.get("/api/codex-models", () => HttpResponse.json({ status: "ok", models: [{ slug: "gpt-a", display_name: "GPT A" }] })),
    );
    const user = userEvent.setup();
    renderCard();
    const select = (await screen.findByTestId("settings-codex-default-model-select")) as HTMLSelectElement;
    await screen.findByRole("option", { name: "GPT A" });
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["Codex's default", "GPT A"]);
    await user.selectOptions(select, "gpt-a");
    await waitFor(() => expect(select.value).toBe("gpt-a"));
    await user.selectOptions(select, "");
    await waitFor(() => expect(putBodies).toEqual([{ codexDefaultModel: "gpt-a" }, { codexDefaultModel: "" }]));
  });

  // @covers FR-01.38
  it("keeps a stored model the catalogue does not list, and says when there is no list", async () => {
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: { codexDefaultModel: "gpt-old" } })),
      http.get("/api/codex-models", () => HttpResponse.json({ status: "unavailable", models: [] })),
    );
    renderCard();
    expect(await screen.findByText(/The model list is not available right now/)).toBeInTheDocument();
    expect((screen.getByTestId("settings-codex-default-model-select") as HTMLSelectElement).value).toBe("gpt-old");
  });

  it("does not render the Codextender port input while integration mode is 'light'", async () => {
    server.use(http.get("/api/settings", () => HttpResponse.json({ data: {} })));
    renderCard();
    await waitFor(() =>
      expect(screen.getByTestId("settings-codex-integration-mode-select")).toBeInTheDocument(),
    );
    expect(screen.queryByTestId("settings-codextender-port-input")).not.toBeInTheDocument();
  });

  it("switching integration mode to Codextender reveals the port input, defaulted to 4000", async () => {
    server.use(
      http.get("/api/settings", () => HttpResponse.json({ data: {} })),
      http.put("/api/settings", async ({ request }) => HttpResponse.json({ data: await request.json() })),
    );
    const user = userEvent.setup();
    renderCard();
    const modeSelect = await screen.findByTestId("settings-codex-integration-mode-select");
    await user.selectOptions(modeSelect, "codextender");
    await waitFor(() =>
      expect((screen.getByTestId("settings-codextender-port-input") as HTMLInputElement).value).toBe(
        "4000",
      ),
    );
  });

  it("reflects a persisted codexIntegrationMode + codextenderPort and saves a port change", async () => {
    const putBodies: Record<string, unknown>[] = [];
    server.use(
      http.get("/api/settings", () =>
        HttpResponse.json({ data: { codexIntegrationMode: "codextender", codextenderPort: 4100 } }),
      ),
      http.put("/api/settings", async ({ request }) => {
        const body = (await request.json()) as Record<string, unknown>;
        putBodies.push(body);
        return HttpResponse.json({ data: body });
      }),
    );
    renderCard();
    const portInput = await screen.findByTestId("settings-codextender-port-input");
    expect((portInput as HTMLInputElement).value).toBe("4100");
    fireEvent.change(portInput, { target: { value: "5000" } });
    await waitFor(() => expect(putBodies).toContainEqual({ codextenderPort: 5000 }));
  });

  it("rejects a fractional or out-of-TCP-range port without saving (PR-review comment, iterate-2026-09-23)", async () => {
    const putBodies: Record<string, unknown>[] = [];
    server.use(
      http.get("/api/settings", () =>
        HttpResponse.json({ data: { codexIntegrationMode: "codextender", codextenderPort: 4100 } }),
      ),
      http.put("/api/settings", async ({ request }) => {
        putBodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ data: {} });
      }),
    );
    renderCard();
    const portInput = await screen.findByTestId("settings-codextender-port-input");
    expect((portInput as HTMLInputElement).value).toBe("4100");

    fireEvent.change(portInput, { target: { value: "4000.5" } });
    fireEvent.change(portInput, { target: { value: "65536" } });
    fireEvent.change(portInput, { target: { value: "0" } });

    expect((portInput as HTMLInputElement).value).toBe("4100");
    expect(putBodies.some((b) => "codextenderPort" in b)).toBe(false);
  });
});
