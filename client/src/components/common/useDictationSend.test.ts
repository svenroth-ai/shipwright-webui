import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { expect, it, vi } from "vitest";
import { useDictationSend } from "./useDictationSend";

function setup() {
  const transmit = vi.fn();
  const { result } = renderHook(() => {
    const [text,setText] = useState("draft");
    const dictation = useDictationSend({
      scope:"one", active:true, canSend:true, canSendDictation:true, text,
      readText: () => text,
      insert: spoken => { const next = text + " " + spoken; setText(next); return next; },
      onSend: () => transmit(text),
    });
    return { dictation,text };
  });
  act(() => result.current.dictation.onStateChange("processing"));
  return { result,transmit };
}

it("uses the next committed draft when Send races a successful transcription", () => {
  const { result,transmit } = setup();
  act(() => {
    const beforeCommit = result.current.dictation;
    beforeCommit.onText("spoken");
    beforeCommit.onStateChange("idle");
    beforeCommit.send();
    beforeCommit.send();
    expect(transmit).not.toHaveBeenCalled();
  });
  expect(transmit).toHaveBeenCalledExactlyOnceWith("draft spoken");
});

it("does not send after Discard races an inserted transcript", () => {
  const { result,transmit } = setup();
  act(() => result.current.dictation.send());
  act(() => {
    const beforeCommit = result.current.dictation;
    beforeCommit.onText("spoken");
    beforeCommit.onStateChange("idle");
    beforeCommit.onDiscard();
  });
  expect(result.current.text).toBe("draft spoken");
  expect(transmit).not.toHaveBeenCalled();
});
