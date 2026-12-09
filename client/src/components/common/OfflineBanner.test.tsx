import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { OfflineBanner } from "./OfflineBanner";

afterEach(() => vi.restoreAllMocks());

// @covers FR-01.38
describe("offline banner", () => {
  it("is absent online, appears when the browser goes offline and goes again", () => {
    const online = vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    render(<OfflineBanner />);
    expect(screen.queryByTestId("offline-banner")).toBeNull();
    online.mockReturnValue(false);
    act(() => void window.dispatchEvent(new Event("offline")));
    expect(screen.getByTestId("offline-banner")).toHaveTextContent("You are offline.");
    expect(screen.getByRole("status")).toBeInTheDocument();
    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event("online")));
    expect(screen.queryByTestId("offline-banner")).toBeNull();
  });

  it("says so at once when the page opens offline", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    render(<OfflineBanner />);
    expect(screen.getByTestId("offline-banner")).toBeInTheDocument();
  });

  it("says the server cannot be reached when the browser is online but the stored shell was opened", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(true);
    const mark = document.createElement("meta");
    mark.name = "shipwright-offline";
    mark.content = "1";
    document.head.append(mark);
    try {
      const reload = vi.fn();
      vi.stubGlobal("location", { ...window.location, reload });
      render(<OfflineBanner />);
      expect(screen.getByTestId("offline-banner")).toHaveTextContent("The server cannot be reached.");
      fireEvent.click(screen.getByRole("button", { name: "Reload" }));
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      mark.remove();
      vi.unstubAllGlobals();
    }
  });

  it("reads as one sentence in one text flow (it wraps, never a narrow column beside the rest)", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    render(<OfflineBanner />);
    const banner = screen.getByTestId("offline-banner");
    expect(banner.className).toContain("flex-wrap");
    expect(banner.querySelectorAll("span")).toHaveLength(1);
  });
});
