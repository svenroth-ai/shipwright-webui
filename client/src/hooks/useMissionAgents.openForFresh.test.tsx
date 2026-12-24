/*
 * useMissionAgents.openForFresh: what it answers when this window's place is gone by the time the fresh scan
 * returns (FR-01.86).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement, StrictMode, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { useMissionAgents } from "./useMissionAgents";

const fetchInfo = vi.hoisted(() => vi.fn());
vi.mock("../lib/sessionInfoApi", () => ({ fetchSessionInfo: fetchInfo }));

const list = (...ids: string[]) => ({ status: "ok", info: { subagents: ids.map((agentId) => ({ agentId, toolUseId: null, state: "running" })) } });
let answer!: (v: unknown) => void;
const from = document.createElement("button");

async function setup(strict = false) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => {
    const tree = createElement(QueryClientProvider, { client }, children);
    return strict ? createElement(StrictMode, null, tree) : tree;
  };
  const view = renderHook(() => useMissionAgents("t1", "active"), { wrapper });
  await waitFor(() => expect(client.getQueryData(["session-info", "t1"])).toBeDefined());
  fetchInfo.mockClear();
  fetchInfo.mockImplementation(() => new Promise((r) => { answer = r; }));
  return view;
}

beforeEach(() => { fetchInfo.mockReset(); fetchInfo.mockResolvedValue(list()); });

describe("opening on an agent the list does not hold yet", () => {
  // @covers FR-01.86
  it("answers 'left' and reads nothing more when its host unmounted during the scan", async () => {
    const view = await setup();
    let outcome!: Promise<unknown>;
    act(() => { outcome = view.result.current.openForFresh(["a1"], from, () => true); });
    view.unmount();
    await act(async () => { answer(list("a1")); await outcome; });
    await expect(outcome).resolves.toBe("left");
    expect(fetchInfo).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("still opens under StrictMode, with one scan", async () => {
    const view = await setup(true);
    let outcome!: Promise<unknown>;
    act(() => { outcome = view.result.current.openForFresh(["a1"], from, () => true); });
    await act(async () => { answer(list("a1")); await outcome; });
    await expect(outcome).resolves.toBe("opened");
    await waitFor(() => expect(view.result.current.open).toBe(true));
    expect(fetchInfo).toHaveBeenCalledTimes(1);
  });
});
