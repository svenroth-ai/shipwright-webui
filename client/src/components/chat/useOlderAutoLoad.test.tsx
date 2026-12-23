/*
 * The next older part loads by itself when the offer comes into view (FR-01.86). jsdom has no IntersectionObserver: a stub
 * records the watches and the test says when the offer is in view.
 */
import { act, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { ChatOlderControl } from "./ChatOlder";
import { useOlderAutoLoad } from "./useOlderAutoLoad";
import { useOlderPages } from "./useOlderPages";

interface Watch { callback: IntersectionObserverCallback; options?: IntersectionObserverInit; target?: Element; on: boolean }
const watches: Watch[] = [];

function stubObserver(): void {
  watches.length = 0;
  vi.stubGlobal("IntersectionObserver", class {
    private readonly watch: Watch;
    constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) { this.watch = { callback, options, on: true }; watches.push(this.watch); }
    observe(target: Element) { this.watch.target = target; }
    disconnect() { this.watch.on = false; }
  });
}
const live = () => watches.filter((w) => w.on);
/** The offer is in view (or not) for every watch that is still open. */
const see = (isIntersecting = true) => act(async () => {
  for (const w of live()) w.callback([{ isIntersecting } as IntersectionObserverEntry], {} as IntersectionObserver);
  await new Promise((r) => setTimeout(r, 0));
});

const user = (id: string): ChatItem => ({ kind: "user", id, text: id, ts: 1 });
const part = (id: string, before: number | null) => async () => new Response(JSON.stringify({ items: [user(id)], before }), { status: 200 });
const failure = async () => new Response("{}", { status: 503 });

function Harness({ before }: { before: number | null }) {
  const scroller = useRef<HTMLDivElement | null>(null);
  const older = useOlderPages("t1", before, "tk");
  useOlderAutoLoad(scroller, older);
  return <div ref={scroller}><ChatOlderControl older={older} /><span data-testid="parts">{older.pages.length}</span></div>;
}

function setup(replies: Array<() => Promise<Response>>, before: number | null = 900) {
  const fetchFn = vi.fn(async () => replies.shift()!());
  vi.stubGlobal("fetch", fetchFn);
  render(<Harness before={before} />);
  return fetchFn;
}

afterEach(() => vi.unstubAllGlobals());

describe("useOlderAutoLoad", () => {
  // @covers FR-01.86
  it("watches the offer inside the scroller with a margin above and loads when it is in view", async () => {
    stubObserver();
    const fetchFn = setup([part("a", null)]);
    expect(live()[0]!.options).toMatchObject({ rootMargin: "200px 0px 0px 0px" });
    expect(live()[0]!.options!.root).toContainElement(live()[0]!.target as HTMLElement);
    expect(live()[0]!.target).toHaveAttribute("data-older-control");
    await see(false);
    expect(fetchFn).not.toHaveBeenCalled();
    await see();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("parts")).toHaveTextContent("1");
    expect(live()).toHaveLength(0); // the beginning is shown
  });

  // @covers FR-01.86
  it("loads the next part when the offer is still in view after one arrived, one request at a time", async () => {
    stubObserver();
    let release = (): void => undefined;
    const held = new Promise<void>((r) => { release = r; });
    const fetchFn = setup([async () => { await held; return part("b", 400)(); }, part("a", null)]);
    await see();
    await see(); // still loading: nothing is watched
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await act(async () => { release(); await new Promise((r) => setTimeout(r, 0)); });
    await see();
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId("parts")).toHaveTextContent("2");
  });

  // @covers FR-01.86
  it("does not load again after a failure; a successful retry brings the watch back", async () => {
    stubObserver();
    const fetchFn = setup([failure, part("b", 400), part("a", null)]);
    await see();
    expect(live()).toHaveLength(0);
    await see();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await act(async () => { screen.getByRole("button", { name: "Try again" }).click(); await new Promise((r) => setTimeout(r, 0)); });
    await see();
    expect(fetchFn).toHaveBeenCalledTimes(3);
  });

  // @covers FR-01.86
  it("does not watch after an empty part", async () => {
    stubObserver();
    const fetchFn = setup([async () => new Response(JSON.stringify({ items: [], before: 1 }), { status: 200 })]);
    await see();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("Nothing to show in this part.");
    expect(live()).toHaveLength(0);
    await see();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("does not watch after a changed history", async () => {
    stubObserver();
    const fetchFn = setup([async () => new Response(JSON.stringify({ error: "history_changed" }), { status: 409 })]);
    await see();
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status")).toHaveTextContent("The history changed");
    expect(live()).toHaveLength(0);
    await see();
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("watches nothing without an older part", () => {
    stubObserver();
    setup([], null);
    expect(watches).toHaveLength(0);
  });

  // @covers FR-01.86
  it("leaves the button as the only way where IntersectionObserver is missing", () => {
    vi.stubGlobal("IntersectionObserver", undefined);
    const fetchFn = setup([]);
    expect(screen.getByRole("button", { name: "Show older messages" })).toBeInTheDocument();
    expect(fetchFn).not.toHaveBeenCalled();
  });
});
