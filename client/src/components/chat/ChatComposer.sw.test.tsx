/* The composer's Stop while a step of a 2.0 change runs (FR-01.86): named unlike the header's "Stop run". */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { ChatMeta } from "../../types/chatWire";
import { ChatComposer, SW_COMPOSER_STOP, SW_COMPOSER_STOP_HINT, SW_COMPOSER_STOP_STEP } from "./ChatComposer";
import { ImagePreviews } from "./chatImages";
import { useChatDraft } from "./useChatDraft";

afterEach(cleanup);

const meta: ChatMeta = { taskId: "t", status: "running", model: null, mode: null, sessionId: null, unknownLines: 0 };

function Harness({ unattended, unattendedStop, onStop }: { unattended?: boolean; unattendedStop?: "now" | "after-step"; onStop: () => void }) {
  const draft = useChatDraft("t1", new ImagePreviews());
  const none = () => undefined;
  return <ChatComposer draft={draft} unattended={unattended} unattendedStop={unattendedStop} meta={meta} ready sending={false} onSend={none} onStop={onStop} onCancelStart={none} onModel={none} onMode={none} />;
}
const named = () => [screen.getByTestId("chat-stop").getAttribute("aria-label"), screen.getByTestId("chat-stop").getAttribute("title")];

describe("Stop while a step runs", () => {
  // @covers FR-01.86
  it("says in a 2.0 chat how the step is stopped, and does what it did", () => {
    const onStop = vi.fn();
    render(<Harness unattended onStop={onStop} />);
    expect(named()).toEqual([SW_COMPOSER_STOP, SW_COMPOSER_STOP_HINT]);
    fireEvent.click(screen.getByTestId("chat-stop"));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it.each(["now", "after-step"] as const)("says what it does where the step can be stopped (%s)", (kind) => {
    const onStop = vi.fn();
    render(<Harness unattended unattendedStop={kind} onStop={onStop} />);
    expect(named()).toEqual([...SW_COMPOSER_STOP_STEP[kind]]);
    fireEvent.click(screen.getByTestId("chat-stop"));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("stays \"Stop\" in a 1.0 chat", () => {
    render(<Harness onStop={() => undefined} />);
    expect(named()).toEqual(["Stop", "Stop"]);
  });
});
