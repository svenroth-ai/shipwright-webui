import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import { TaskViewContext } from "../../../contexts/TaskViewContext";
import type { ExternalTask } from "../../../lib/externalApi";
import { AnswerInTerminalButton } from "./AnswerInTerminalButton";

const task = { taskId: "t1", state: "active" } as ExternalTask;

describe("AnswerInTerminalButton in chat view (E-15)", () => {
  // @covers FR-01.86
  it("offers Open chat, which shows the chat and sends no launch request", () => {
    const spy = vi.fn();
    globalThis.fetch = spy as unknown as typeof fetch;
    const showWorkspace = vi.fn();
    render(
      <MemoryRouter><QueryClientProvider client={new QueryClient()}>
        <TaskViewContext.Provider value={{ view: "chat", settingChanged: false, fallBackToTerminal: () => undefined, showWorkspace, requestReload: () => undefined }}>
          <AnswerInTerminalButton task={task} />
        </TaskViewContext.Provider>
      </QueryClientProvider></MemoryRouter>,
    );
    expect(screen.queryByTestId("askuser-answer-in-terminal")).toBeNull();
    fireEvent.click(screen.getByTestId("askuser-open-chat"));
    expect(showWorkspace).toHaveBeenCalledTimes(1);
    expect(spy).not.toHaveBeenCalled();
  });
});
