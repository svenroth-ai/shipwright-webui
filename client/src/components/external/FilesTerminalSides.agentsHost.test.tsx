/*
 * The right card hosts the Agents window while it is on screen, and also while only the chat beside it is
 * (a phone shows one pane at a time). Otherwise it reads nothing and registers nothing (FR-01.86).
 */
import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { ExternalTask } from "../../lib/externalApi";
import { ViewCard } from "./FilesTerminalSides";

const read = vi.fn();
const register = vi.fn();
const dock = vi.fn();
vi.mock("../../hooks/useMissionAgents", () => ({ useMissionAgents: (id: string | null) => { read(id); return { setOpen: () => undefined, openFor: () => false }; } }));
vi.mock("./agentsWindowSlot", () => ({ useRegisterAgentsWindow: (_place: string, _open: unknown, enabled: boolean) => register(enabled) }));
vi.mock("./mission/AgentsDock", () => ({ AgentsDock: () => { dock(); return null; } }));
vi.mock("./mission/MissionInfoSidebar", () => ({ MissionInfoSidebar: () => null }));

const card = (visible: boolean, chatOnScreen: boolean) => (
  <ViewCard task={{ taskId: "t1", state: "active" } as ExternalTask} compact visible={visible} chatOnScreen={chatOnScreen} segment="info" onSegmentChange={() => undefined}
    request={null} onActivePathChange={() => undefined} selectedPath={null} onSelect={() => undefined} onBack={() => undefined} />
);

beforeEach(() => { read.mockClear(); register.mockClear(); dock.mockClear(); });

describe("right card as host of the Agents window", () => {
  // @covers FR-01.86
  it("hosts the window while only the chat is on screen", () => {
    render(card(false, true));
    expect(read).toHaveBeenLastCalledWith("t1");
    expect(register).toHaveBeenLastCalledWith(true);
    expect(dock).toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("reads and registers nothing while neither the card nor the chat is on screen", () => {
    render(card(false, false));
    expect(read).toHaveBeenLastCalledWith(null);
    expect(register).toHaveBeenLastCalledWith(false);
  });
});
