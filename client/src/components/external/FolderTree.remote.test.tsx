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
    const body = include ? { entries: ALL } : { entries: ALL.filter((e) => !e.ignored), ignoredOmitted: true, ignoredDefault: true };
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
  it("switching it off again hides the rows without another request", async () => {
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
    expect(f).toHaveBeenCalledTimes(1); // a pure client-side filter when nothing was left out
    expect((screen.getByTestId("folder-tree-show-ignored-toggle") as HTMLInputElement).checked).toBe(false);
  });

  // @covers FR-01.02
  it("a toggle that cannot change anything (local caller, nothing left out) does not reload or collapse the tree", async () => {
    localStorage.setItem("webui.tree.hideIgnored.p", "true");
    const f = vi.fn(async () => new Response(JSON.stringify({ entries: ALL }), { status: 200 }));
    globalThis.fetch = f as unknown as typeof fetch;
    render(<FolderTree projectId="p" selectedPath={null} onSelect={() => {}} />);
    await waitFor(() => screen.getByTestId("folder-tree-row-src"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("folder-tree-show-ignored-toggle"));
    });
    await waitFor(() => screen.getByTestId("folder-tree-row-.env"));
    expect(f).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.02
  it("the toggle reads off when a deeper level left entries out even though the root did not", async () => {
    const f = vi.fn(async (url: string | URL | Request) => {
      const q = new URL(String(url), "http://x").searchParams;
      const sub = q.get("path") === "src";
      const body = sub
        ? { entries: [{ name: "a.ts", kind: "file", ignored: false }], ignoredOmitted: true, ignoredDefault: true }
        : { entries: [{ name: "src", kind: "dir", ignored: false }] };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    globalThis.fetch = f as unknown as typeof fetch;
    render(<FolderTree projectId="p" selectedPath={null} onSelect={() => {}} />);
    await waitFor(() => screen.getByTestId("folder-tree-row-src"));
    expect((screen.getByTestId("folder-tree-show-ignored-toggle") as HTMLInputElement).checked).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByTestId("folder-tree-row-src"));
    });
    await waitFor(() => screen.getByTestId("folder-tree-row-src/a.ts"));
    expect((screen.getByTestId("folder-tree-show-ignored-toggle") as HTMLInputElement).checked).toBe(false);
  });

  // @covers FR-01.02
  it("a tree answer for the previous project that arrives after switching projects is dropped", async () => {
    let releaseOld: (r: Response) => void = () => {};
    const f = vi.fn((url: string | URL | Request) => {
      if (String(url).includes("/projects/old/")) return new Promise<Response>((res) => (releaseOld = res));
      return Promise.resolve(new Response(JSON.stringify({ entries: [{ name: "fresh", kind: "file", ignored: false }] }), { status: 200 }));
    });
    globalThis.fetch = f as unknown as typeof fetch;
    const { rerender } = render(<FolderTree projectId="old" selectedPath={null} onSelect={() => {}} />);
    await waitFor(() => expect(f).toHaveBeenCalledTimes(1));
    rerender(<FolderTree projectId="new" selectedPath={null} onSelect={() => {}} />);
    await waitFor(() => screen.getByTestId("folder-tree-row-fresh"));
    await act(async () => {
      releaseOld(new Response(JSON.stringify({ entries: [{ name: "stale", kind: "file", ignored: false }] }), { status: 200 }));
    });
    expect(screen.queryByTestId("folder-tree-row-stale")).toBeNull();
    expect(screen.getByTestId("folder-tree-row-fresh")).toBeTruthy();
  });

  // @covers FR-01.02
  it("a remote root with nothing left out still starts with the toggle off (the default is the remote one)", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ entries: [{ name: "src", kind: "dir", ignored: false }], ignoredDefault: true }), { status: 200 }));
    globalThis.fetch = f as unknown as typeof fetch;
    render(<FolderTree projectId="p" selectedPath={null} onSelect={() => {}} />);
    await waitFor(() => screen.getByTestId("folder-tree-row-src"));
    expect((screen.getByTestId("folder-tree-show-ignored-toggle") as HTMLInputElement).checked).toBe(false);
  });

  // @covers FR-01.02
  it("switching on while a level is still loading drops that stale answer and reloads with the option", async () => {
    let releaseSub: (r: Response) => void = () => {};
    const rootAnswer = { entries: [{ name: "src", kind: "dir", ignored: false }], ignoredDefault: true };
    const f = vi.fn((url: string | URL | Request) => {
      const q = new URL(String(url), "http://x").searchParams;
      if (q.get("path") === "src" && q.get("includeIgnored") !== "1") return new Promise<Response>((res) => (releaseSub = res));
      if (q.get("path") === "src") return Promise.resolve(new Response(JSON.stringify({ entries: [{ name: "a.ts", kind: "file", ignored: false }, { name: ".env", kind: "file", ignored: true }] }), { status: 200 }));
      return Promise.resolve(new Response(JSON.stringify(q.get("includeIgnored") === "1" ? { entries: rootAnswer.entries } : rootAnswer), { status: 200 }));
    });
    globalThis.fetch = f as unknown as typeof fetch;
    render(<FolderTree projectId="p" selectedPath={null} onSelect={() => {}} />);
    await waitFor(() => screen.getByTestId("folder-tree-row-src"));
    await act(async () => {
      fireEvent.click(screen.getByTestId("folder-tree-row-src")); // sub-level request stays in flight, asked without the option
    });
    await act(async () => {
      fireEvent.click(screen.getByTestId("folder-tree-show-ignored-toggle")); // switch on
    });
    await act(async () => {
      releaseSub(new Response(JSON.stringify({ entries: [{ name: "a.ts", kind: "file", ignored: false }], ignoredOmitted: true, ignoredDefault: true }), { status: 200 }));
    });
    expect((screen.getByTestId("folder-tree-show-ignored-toggle") as HTMLInputElement).checked).toBe(true); // the stale default answer did not flip it off
    expect(f.mock.calls.some((c) => String(c[0]).includes("includeIgnored=1"))).toBe(true);
  });
});
