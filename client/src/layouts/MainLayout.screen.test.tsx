/*
 * MainLayout writes `data-screen` on <html> (FR-01.38). The tablet rule excludes `data-screen="phone"`, so a
 * missing attribute would hand a phone held sideways the tablet density.
 */
import { render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MainLayout } from "./MainLayout";

vi.mock("../hooks/useExternalInbox", () => ({ useExternalInbox: () => ({ data: [] }) }));

const root = document.documentElement;
const screenOf = (width: number, height: number) => vi.stubGlobal("screen", { width, height });
const mount = () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter([{ path: "/", element: <MainLayout />, children: [{ index: true, element: <div /> }] }]);
  return render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
};

beforeEach(() => {
  vi.stubGlobal("EventSource", vi.fn().mockImplementation(() => ({ close: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete root.dataset.screen;
});

describe("MainLayout screen class", () => {
  // @covers FR-01.38
  it("marks a phone held sideways as a phone screen", () => {
    screenOf(844, 390);
    mount();
    expect(root.dataset.screen).toBe("phone");
  });

  // @covers FR-01.38
  it("marks a tablet screen as not a phone", () => {
    screenOf(1180, 820);
    mount();
    expect(root.dataset.screen).toBe("large");
  });

  // @covers FR-01.38
  it("reads the screen again on resize, and stops after unmount", () => {
    screenOf(390, 844);
    const view = mount();
    screenOf(884, 1104); // a foldable opened
    window.dispatchEvent(new Event("resize"));
    expect(root.dataset.screen).toBe("large");
    view.unmount();
    screenOf(390, 844);
    window.dispatchEvent(new Event("resize"));
    expect(root.dataset.screen).toBe("large");
  });
});
