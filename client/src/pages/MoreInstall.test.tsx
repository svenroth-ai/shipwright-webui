/*
 * The install entry on More and in Settings (FR-01.38, unit pwa).
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse } from "msw";

import { InstallAppCard } from "../components/settings/InstallAppCard";
import { visibleSettingsSections } from "../components/settings/settingsSections";
import { resetInstallState, watchInstallPrompt } from "../lib/installApp";
import { server } from "../test/mocks/server";
import { installViewport } from "../test/viewport";
import MorePage from "./MorePage";

let restore: (() => void) | undefined;
afterEach(() => {
  restore?.();
  restore = undefined;
  resetInstallState();
  vi.restoreAllMocks();
});

function renderMore() {
  restore = installViewport({ width: 390, touch: true });
  server.use(http.get("/api/diagnostics", () => HttpResponse.json({ app: { version: "1" }, claudeCli: { raw: "", parsed: null, minSupported: "1", supported: true }, sessions: { total: 0, byState: {} } })));
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter>
        <MorePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const iPhone = () => vi.spyOn(window.navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)");

// @covers FR-01.38
describe("Install as app", () => {
  it("is not on More where the browser cannot install the app", () => {
    renderMore();
    expect(screen.getByTestId("more-page")).toBeInTheDocument(); // the page is there, so the entry's absence means something
    expect(screen.getByRole("link", { name: /Settings/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Install as app/ })).toBeNull();
  });

  it("on an iPhone, More opens the Share, Add to Home Screen steps in a sheet", () => {
    iPhone();
    renderMore();
    fireEvent.click(screen.getByRole("button", { name: /^Install as app/ }));
    const sheet = screen.getByTestId("install-sheet");
    const steps = within(sheet).getAllByRole("listitem").map((li) => li.textContent);
    expect(steps[0]).toMatch(/Open the Share menu/);
    expect(steps[1]).toMatch(/Add to Home Screen/);
    expect(steps).toHaveLength(3);
    fireEvent.click(within(sheet).getByRole("button", { name: "Got it" }));
    expect(screen.queryByTestId("install-sheet")).toBeNull();
  });

  it("is hidden on More when the app already runs installed", () => {
    iPhone();
    renderMore();
    expect(screen.getByRole("button", { name: /^Install as app/ })).toBeInTheDocument(); // present before it runs installed
    const real = window.matchMedia;
    window.matchMedia = ((q: string) => ({ ...real(q), matches: q === "(display-mode: standalone)" })) as typeof window.matchMedia;
    try {
      cleanup();
      render(<MemoryRouter><QueryClientProvider client={new QueryClient()}><MorePage /></QueryClientProvider></MemoryRouter>);
      expect(screen.getByTestId("more-page")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Install as app/ })).toBeNull();
    } finally {
      window.matchMedia = real;
    }
  });

  it("where the browser has a prompt, More and Settings ask the browser", async () => {
    watchInstallPrompt();
    const prompt = vi.fn().mockResolvedValue(undefined);
    const e = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: "dismissed" }) });
    window.dispatchEvent(e);
    render(<InstallAppCard />);
    fireEvent.click(screen.getByTestId("install-app-button"));
    await waitFor(() => expect(prompt).toHaveBeenCalledTimes(1));
    // the prompt works once: the entry is gone until the browser offers it again
    await waitFor(() => expect(screen.queryByTestId("install-app-card")).toBeNull());
  });

  it("the Settings card shows the steps on an iPhone and nothing elsewhere", () => {
    const first = render(<InstallAppCard />);
    expect(first.container).toBeEmptyDOMElement();
    first.unmount();
    iPhone();
    render(<InstallAppCard />);
    expect(screen.getByTestId("install-steps")).toBeInTheDocument();
  });

  it("Settings lists the card only when it can be used", () => {
    expect(visibleSettingsSections(false).map((s) => s.id)).not.toContain("install-app");
    expect(visibleSettingsSections(false, true).map((s) => s.id)).toContain("install-app");
  });
});
