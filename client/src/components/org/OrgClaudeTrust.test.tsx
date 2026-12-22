import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchClaudeFolderTrust } from "../../lib/assistantWizardApi";
import { copyText } from "../../lib/clipboard";
import { OrgClaudeTrust } from "./OrgClaudeTrust";

vi.mock("../../lib/assistantWizardApi", () => ({ fetchClaudeFolderTrust: vi.fn() }));
vi.mock("../../lib/clipboard", () => ({ copyText: vi.fn() }));

const fetchTrust = vi.mocked(fetchClaudeFolderTrust);
const copy = vi.mocked(copyText);
const root = "C:/Synthetic/Assistants";

function show() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  render(<QueryClientProvider client={queryClient}><OrgClaudeTrust /></QueryClientProvider>);
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe("Claude Code trust in Org", () => {
  it("respects existing narrow trust and checks again after local approval", async () => { // @covers FR-01.73
    fetchTrust.mockResolvedValueOnce({ state: "current_trusted" })
      .mockResolvedValueOnce({ state: "current_trusted", folder: root })
      .mockResolvedValueOnce({ state: "root_trusted" });
    copy.mockRejectedValueOnce(new Error("clipboard blocked")).mockResolvedValueOnce(undefined);
    show();
    await screen.findByText(/trusts the current assistants/);
    expect(screen.queryByText(root)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Show setup instructions" }));
    await screen.findByText(root);
    expect(fetchTrust).toHaveBeenNthCalledWith(2, true, expect.any(AbortSignal));
    fireEvent.click(screen.getByRole("button", { name: "Copy folder path" }));
    await screen.findByText(/Could not copy automatically/);
    fireEvent.click(screen.getByRole("button", { name: "Copy folder path" }));
    await screen.findByText("Folder copied.");
    expect(copy).toHaveBeenCalledWith(root);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText(/trusts this folder/);
    expect(screen.queryByText(root)).toBeNull();
  });

  it("hides an explicitly disclosed path if the repeat check loses access", async () => { // @covers FR-01.73
    fetchTrust.mockResolvedValueOnce({ state: "partial" })
      .mockResolvedValueOnce({ state: "partial", folder: root })
      .mockRejectedValueOnce(new Error("access denied"));
    show();
    await screen.findByText(/trusts some assistant work folders/);
    fireEvent.click(screen.getByRole("button", { name: "Show setup instructions" }));
    await screen.findByText(root);
    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await screen.findByText(/could not be confirmed/);
    expect(screen.queryByText(root)).toBeNull();
    expect(fetchTrust).toHaveBeenCalledTimes(3);
  });

  it.each(["unavailable", "root_trusted"] as const)("does not show a prerequisite when status is %s", async (state) => { // @covers FR-01.73
    fetchTrust.mockResolvedValue({ state });
    show();
    await waitFor(() => expect(fetchTrust).toHaveBeenCalledOnce());
    expect(screen.queryByRole("region", { name: "Claude Code folder trust" })).toBeNull();
  });
});
