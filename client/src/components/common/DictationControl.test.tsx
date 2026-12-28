import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DictationControl } from "./DictationControl";
import { ConversationComposer } from "./ConversationComposer";
import { useState } from "react";
import { type DictationView } from "../../lib/dictationApi";

const settings: DictationView = { ready: true, issue: null, revision: "r1", settings: {
  enabled: true, provider: "local", model: "turbo", inputLanguage: "de", outputLanguage: "de",
  mode: "verbatim", instructions: "", terms: [], corrections: [],
} };
const stopped = vi.fn();
const microphone = vi.fn();
const send = vi.fn();
const fetcher = vi.fn();
class Recorder {
  stream: MediaStream;
  state = "inactive";
  mimeType = "audio/webm";
  ondataavailable?: (event: { data: Blob }) => void;
  onstop?: () => void;
  static isTypeSupported = () => true;
  constructor(stream: MediaStream) { this.stream = stream; }
  start() { this.state = "recording"; }
  stop() {
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["synthetic audio"], { type: "audio/webm" }) });
    this.onstop?.();
  }
}
const answer = (text = "new text") => new Response(JSON.stringify({ data: { text } }), { status: 200 });
function harness() {
  function Composer() {
    const [text, setText] = useState("hello world");
    return <ConversationComposer text={text} setText={setText} canSend sending={false} onSend={send} actions={null} />;
  }
  return render(<Composer />);
}
async function record() {
  fireEvent.click(await screen.findByRole("button", { name: "Dictate message" }));
  fireEvent.click(await screen.findByRole("button", { name: "Stop recording" }));
}
beforeEach(() => {
  settings.ready = true;
  settings.settings.enabled = true;
  stopped.mockReset(); send.mockReset(); microphone.mockReset();
  microphone.mockResolvedValue({ getTracks: () => [{ stop: stopped }] });
  vi.stubGlobal("MediaRecorder", Recorder);
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: microphone } });
  fetcher.mockReset();
  fetcher.mockImplementation((url: string) => Promise.resolve(url.includes("/settings/") ? new Response(JSON.stringify({ data: settings })) : answer()));
  vi.stubGlobal("fetch", fetcher);
});
afterEach(() => { vi.unstubAllGlobals(); Reflect.deleteProperty(navigator, "mediaDevices"); });

describe("shared dictation", () => {
  // @covers FR-01.86
  it("hides the microphone when the backend is disabled or not ready", async () => {
    settings.settings.enabled = false;
    const {unmount} = render(<DictationControl onText={vi.fn()} />);
    await waitFor(() => expect(fetcher).toHaveBeenCalled());
    expect(screen.queryByRole("button",{name:"Dictate message"})).toBeNull();
    unmount();
    settings.settings.enabled = true;
    settings.ready = false;
    render(<DictationControl onText={vi.fn()} />);
    await waitFor(() => expect(screen.queryByRole("button",{name:"Dictate message"})).toBeNull());
    expect(microphone).not.toHaveBeenCalled();
  });
  // @covers FR-01.86
  it("inserts at the selected caret, leaves Send untouched and supports a second keyboard-free recording", async () => {
    harness();
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;
    input.setSelectionRange(5, 5);
    await record();
    await waitFor(() => expect(input).toHaveValue("hello new text world"));
    expect(send).not.toHaveBeenCalled();
    input.setSelectionRange(input.value.length, input.value.length);
    await record();
    await waitFor(() => expect(input).toHaveValue("hello new text world new text"));
    expect(fetcher.mock.calls.filter(([url]) => url === "/api/dictation")).toHaveLength(2);
    expect(fetcher.mock.calls.find(([url]) => url === "/api/dictation")?.[1].headers["X-Dictation-Revision"]).toBe("r1");
  });
  it("inserts after a selection without replacing existing words", async () => {
    harness();
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;
    input.setSelectionRange(0, 5);
    await record();
    await waitFor(() => expect(input).toHaveValue("hello new text world"));
  });
  it("keeps failed audio for manual retry and preserves text edited during transcription", async () => {
    let resolve!: (value: Response) => void;
    fetcher.mockImplementation((url: string) => url.includes("/settings/") ? Promise.resolve(new Response(JSON.stringify({data:settings}))) : new Promise<Response>(r => { resolve = r; }));
    harness();
    const input = screen.getByRole("textbox");
    await record();
    fireEvent.change(input, { target: { value: "Edited while pending" } });
    await act(async () => resolve(new Response(JSON.stringify({ error: "Offline" }), {status:503})));
    expect(await screen.findByRole("alert")).toHaveTextContent("Offline");
    fireEvent.click(screen.getByRole("button", { name:"Retry" }));
    await act(async () => resolve(answer("recovered")));
    await waitFor(() => expect(input).toHaveValue("Edited while pending recovered"));
    expect(send).not.toHaveBeenCalled();
  });
  it("does not upload when permission is denied", async () => {
    microphone.mockRejectedValue(new Error("denied"));
    render(<DictationControl onText={vi.fn()} />);
    fireEvent.click(await screen.findByRole("button", { name:"Dictate message" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Microphone unavailable");
    expect(fetcher.mock.calls.every(([url]) => url.includes("/settings/"))).toBe(true);
  });
  it("discards the recording when the task is left", async () => {
    const insert=vi.fn();
    const { rerender }=render(<DictationControl active onText={insert} />);
    fireEvent.click(await screen.findByRole("button",{name:"Dictate message"}));
    await screen.findByRole("button",{name:"Stop recording"});
    rerender(<DictationControl active={false} onText={insert} />);
    expect(stopped).toHaveBeenCalled();
    expect(insert).not.toHaveBeenCalled();
    expect(fetcher.mock.calls.every(([url]) => url.includes("/settings/"))).toBe(true);
  });
});
