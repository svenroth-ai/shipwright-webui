/*
 * FolderTree against a REMOTE-served app (FR-01.19): the server leaves
 * gitignored entries out until the user explicitly switches "Show ignored
 * entries" on, and the toggle must say what is true (off) instead of claiming
 * entries that are not there.
 *
 * @covers FR-01.02 (folded from FR-01.19)
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, fireEvent, act } from "@testing-library/react";

import { FolderTree } from "./FolderTree";

const ALL = [
  { name: "src", kind: "dir", ignored: false },
  { name: ".env", kind: "file", ignored: true },
];

/** A server that treats every caller as remote: ignored entries only with includeIgnored=1. */
function remoteServer() {
  return vi.fn(async (url: string | URL | Request) => {
    const q = new URL(String(url), "http://x").searchParams;
    const include = q.get("includeIgnored") === "1";
    const body = include ? { entries: ALL } : { entries: ALL.filter((e) => !e.ignored), ignoredOmitted: true };
    return new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } });
  });
}

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe("FolderTree: remote-served app, ignored entries off until asked for", () => {
  // @covers FR-01.02
  it("first load sends no includeIgnored, shows no ignored row, and the toggle is off", async () => {
    const f = remoteServer();
    globalThis.fetch = f as unknown as typeof fetch;
    render(<FolderTree projectId="p" selectedPath={null} onSelect={() => {}} />);
    await waitFor(() => screen.getByTestId("folder-tree-row-src"));
    expect(screen.queryByTestId("folder-tree-row-.env")).toBeNull();
    expect(String(f.mock.calls[0][0])).not.toContain("includeIgnored");
    expect((screen.getByTestId("folder-tree-show-ignored-toggle") as HTMLInputElement).checked).toBe(false);
  });

  // @covers FR-01.02
  it("switching Show ignored entries on asks the server explicitly and then lists them", async () => {
    const f = remoteServer();
    globalThis.fetch = f as unknown as typeof fetch;
    render(<FolderTree projectId="p" selectedPath={null} onSelect={() => {}} />);
    await waitFor(() => screen.getByTestId("folder-tree-row-src"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("folder-tree-show-ignored-toggle"));
    });
    await waitFor(() => screen.getByTestId("folder-tree-row-.env"));
    expect(String(f.mock.calls.at(-1)![0])).toContain("includeIgnored=1");
    expect((screen.getByTestId("folder-tree-show-ignored-toggle") as HTMLInputElement).checked).toBe(true);
    expect(localStorage.getItem("webui.tree.hideIgnored.p")).toBe("false");
  });

  // @covers FR-01.02
  it("switching it off again stops sending the option and hides the rows", async () => {
    localStorage.setItem("webui.tree.hideIgnored.p", "false");
    const f = remoteServer();
    globalThis.fetch = f as unknown as typeof fetch;
    render(<FolderTree projectId="p" selectedPath={null} onSelect={() => {}} />);
    await waitFor(() => screen.getByTestId("folder-tree-row-.env"));
    expect(String(f.mock.calls[0][0])).toContain("includeIgnored=1"); // stored explicit show: the first load already asks
    expect((screen.getByTestId("folder-tree-show-ignored-toggle") as HTMLInputElement).checked).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByTestId("folder-tree-show-ignored-toggle"));
    });
    await waitFor(() => expect(screen.queryByTestId("folder-tree-row-.env")).toBeNull());
    expect(String(f.mock.calls.at(-1)![0])).not.toContain("includeIgnored");
  });

  // @covers FR-01.02
  it("a stale answer that arrives after the toggle flipped back is dropped", async () => {
    let releaseOpted: (r: Response) => void = () => {};
    const omitted = () => new Response(JSON.stringify({ entries: ALL.filter((e) => !e.ignored), ignoredOmitted: true }), { status: 200 });
    const f = vi.fn((url: string | URL | Request) => {
      const include = new URL(String(url), "http://x").searchParams.get("includeIgnored") === "1";
      if (include) return new Promise<Response>((res) => (releaseOpted = res));
      return Promise.resolve(omitted());
    });
    globalThis.fetch = f as unknown as typeof fetch;
    render(<FolderTree projectId="p" selectedPath={null} onSelect={() => {}} />);
    await waitFor(() => screen.getByTestId("folder-tree-row-src"));
    const toggle = screen.getByTestId("folder-tree-show-ignored-toggle");
    await act(async () => { fireEvent.click(toggle); }); // on: request A (explicit) stays pending
    await act(async () => { fireEvent.click(toggle); }); // off again: request B (plain) resolves
    await waitFor(() => screen.getByTestId("folder-tree-row-src"));
    await act(async () => { releaseOpted(new Response(JSON.stringify({ entries: ALL }), { status: 200 })); });
    expect(screen.queryByTestId("folder-tree-row-.env")).toBeNull(); // stale A did not overwrite B
    expect((screen.getByTestId("folder-tree-show-ignored-toggle") as HTMLInputElement).checked).toBe(false);
  });
});
