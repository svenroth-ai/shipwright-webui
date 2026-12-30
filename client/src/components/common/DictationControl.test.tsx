import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DictationControl } from "./DictationControl";
import { ConversationComposer } from "./ConversationComposer";
import { TitleFieldFragment, DescriptionFieldFragment } from "../external/NewIssueModal/SimpleFields";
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
function harness(initialText = "hello world") {
  function Composer() {
    const [text, setText] = useState(initialText);
    return <ConversationComposer text={text} setText={setText} canSend={!!text.trim()} canSendDictation sending={false} onSend={() => send(text)} actions={null} />;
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
  it("finishes recording on Send and submits the inserted text once even with repeated Enter", async () => {
    let resolve!: (value: Response) => void;
    fetcher.mockImplementation((url: string) => url.includes("/settings/") ? Promise.resolve(new Response(JSON.stringify({data:settings}))) : new Promise<Response>(r => { resolve = r; }));
    harness();
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;
    input.setSelectionRange(5, 5);
    fireEvent.click(await screen.findByRole("button", {name:"Dictate message"}));
    await screen.findByRole("button", {name:"Stop recording"});
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    expect(await screen.findByText("Transcribing before sending…")).toBeVisible();
    expect(screen.getByRole("button", {name:"Send"})).toBeDisabled();
    fireEvent.keyDown(input, {key:"Enter"});
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    expect(send).not.toHaveBeenCalled();
    expect(input).toHaveValue("hello world");
    await act(async () => resolve(answer()));
    expect(send).toHaveBeenCalledExactlyOnceWith("hello new text world");
    expect(fetcher.mock.calls.filter(([url]) => url === "/api/dictation")).toHaveLength(1);
  });

  it("can send audio alone and accepts Send while a standalone Stop is still transcribing", async () => {
    let resolve!: (value: Response) => void;
    fetcher.mockImplementation((url: string) => url.includes("/settings/") ? Promise.resolve(new Response(JSON.stringify({data:settings}))) : new Promise<Response>(r => { resolve = r; }));
    harness("");
    expect(screen.getByRole("button", {name:"Send"})).toBeDisabled();
    await record();
    expect(screen.getByRole("button", {name:"Send"})).toBeEnabled();
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    expect(send).not.toHaveBeenCalled();
    await act(async () => resolve(answer("audio alone")));
    expect(send).toHaveBeenCalledExactlyOnceWith("audio alone");
  });

  it("does not submit any partial message when transcription fails; retry inserts only", async () => {
    let resolve!: (value: Response) => void;
    fetcher.mockImplementation((url: string) => url.includes("/settings/") ? Promise.resolve(new Response(JSON.stringify({data:settings}))) : new Promise<Response>(r => { resolve = r; }));
    harness();
    fireEvent.click(await screen.findByRole("button", {name:"Dictate message"}));
    await screen.findByRole("button", {name:"Stop recording"});
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    await act(async () => resolve(new Response(JSON.stringify({error:"Offline"}), {status:503})));
    expect(screen.getByRole("alert")).toHaveTextContent("Offline");
    expect(screen.getByRole("textbox")).toHaveValue("hello world");
    expect(screen.getByRole("button", {name:"Send"})).toBeDisabled();
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {name:"Retry"}));
    await act(async () => resolve(answer()));
    expect(screen.getByRole("textbox")).toHaveValue("new text hello world");
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps edits made during transcription and drops queued Send on discard", async () => {
    let resolve!: (value: Response) => void;
    fetcher.mockImplementation((url: string) => url.includes("/settings/") ? Promise.resolve(new Response(JSON.stringify({data:settings}))) : new Promise<Response>(r => { resolve = r; }));
    harness();
    const input = screen.getByRole("textbox");
    await record();
    fireEvent.change(input, {target:{value:"Edited draft"}});
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    await act(async () => resolve(answer("complete")));
    expect(send).toHaveBeenCalledExactlyOnceWith("Edited draft complete");
    send.mockClear();
    await record();
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    fireEvent.click(screen.getByRole("button", {name:"Discard recording"}));
    await act(async () => resolve(answer("cancelled")));
    expect(input).toHaveValue("Edited draft complete");
    expect(send).not.toHaveBeenCalled();
  });

  it("retains the transcript without sending when the send gate changes, and rejects results for an old target", async () => {
    let resolve!: (value: Response) => void;
    fetcher.mockImplementation((url: string) => url.includes("/settings/") ? Promise.resolve(new Response(JSON.stringify({data:settings}))) : new Promise<Response>(r => { resolve = r; }));
    function Composer({ allowed, scope, attachmentIdentity }: {allowed:boolean;scope:string;attachmentIdentity?:string}) {
      const [text,setText] = useState("hello world");
      return <ConversationComposer text={text} setText={setText} canSend={allowed && !!text.trim()} canSendDictation={allowed}
        sending={false} onSend={() => send(text)} actions={null} dictationScope={scope} attachmentIdentity={attachmentIdentity}/>;
    }
    const { rerender } = render(<Composer allowed scope="first"/>);
    await record();
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    rerender(<Composer allowed={false} scope="first"/>);
    await act(async () => resolve(answer("retained")));
    expect(screen.getByRole("textbox")).toHaveValue("retained hello world");
    rerender(<Composer allowed scope="first"/>);
    expect(send).not.toHaveBeenCalled();
    await record();
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    rerender(<Composer allowed scope="other"/>);
    await act(async () => resolve(answer("wrong target")));
    expect(screen.getByRole("textbox")).toHaveValue("retained hello world");
    expect(send).not.toHaveBeenCalled();
    await record();
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    rerender(<Composer allowed scope="other" attachmentIdentity="changed attachment"/>);
    await act(async () => resolve(answer("kept")));
    expect(screen.getByRole("textbox")).toHaveValue("retained kept hello world");
    expect(send).not.toHaveBeenCalled();
  });

  it("leaves the complete transcript unsent if the draft changes after Send", async () => {
    let resolve!: (value: Response) => void;
    fetcher.mockImplementation((url: string) => url.includes("/settings/") ? Promise.resolve(new Response(JSON.stringify({data:settings}))) : new Promise<Response>(r => { resolve = r; }));
    harness();
    await record();
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    const input = screen.getByRole("textbox");
    fireEvent.change(input, {target:{value:"Revised after sending"}});
    await act(async () => resolve(answer("full transcription")));
    expect(input).toHaveValue("Revised after sending full transcription");
    expect(send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    expect(send).toHaveBeenCalledExactlyOnceWith("Revised after sending full transcription");
  });

  it("uses Enter as explicit Send during an audio-only recording on a keyboard layout", async () => {
    harness("");
    const input = screen.getByRole("textbox");
    fireEvent.click(await screen.findByRole("button", {name:"Dictate message"}));
    await screen.findByRole("button", {name:"Stop recording"});
    fireEvent.keyDown(input, {key:"Enter"});
    fireEvent.keyDown(input, {key:"Enter", repeat:true});
    await waitFor(() => expect(send).toHaveBeenCalledExactlyOnceWith("new text"));
    expect(fetcher.mock.calls.filter(([url]) => url === "/api/dictation")).toHaveLength(1);
  });

  it("does not send when the transcript exceeds the draft limit", async () => {
    function Composer() {
      const [text,setText] = useState("hello");
      return <ConversationComposer text={text} setText={setText} canSend canSendDictation
        sending={false} onSend={() => send(text)} actions={null} maxLength={6}/>;
    }
    render(<Composer/>);
    fireEvent.click(await screen.findByRole("button", {name:"Dictate message"}));
    await screen.findByRole("button", {name:"Stop recording"});
    fireEvent.click(screen.getByRole("button", {name:"Send"}));
    expect(await screen.findByRole("alert")).toHaveTextContent("too long");
    expect(screen.getByRole("textbox")).toHaveValue("hello");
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

// @covers FR-01.38
it("dictates into each task field independently and preserves edits during recording", async () => {
  function TaskFields() {
    const [title,setTitle] = useState("Hello world");
    const [description,setDescription] = useState("Existing draft");
    return <><TitleFieldFragment title={title} setTitle={setTitle} /><DescriptionFieldFragment description={description} setDescription={setDescription} /></>;
  }
  render(<TaskFields />);
  const title = screen.getByLabelText("Title") as HTMLInputElement;
  const description = screen.getByLabelText("Description") as HTMLTextAreaElement;
  title.setSelectionRange(5, 5);
  fireEvent.click(await screen.findByRole("button",{name:"Dictate title"}));
  fireEvent.click(await screen.findByRole("button",{name:"Stop recording"}));
  await waitFor(() => expect(title).toHaveValue("Hello new text world"));
  expect(description).toHaveValue("Existing draft");
  fireEvent.click(await screen.findByRole("button",{name:"Dictate description"}));
  fireEvent.change(description,{target:{value:"Edited while recording"}});
  fireEvent.click(await screen.findByRole("button",{name:"Stop recording"}));
  await waitFor(() => expect(description).toHaveValue("Edited while recording new text"));
  expect(title).toHaveValue("Hello new text world");
});

// @covers FR-01.86
it("checks readiness again when a suspended page is shown", async () => {
  settings.settings.enabled = false;
  render(<DictationControl onText={vi.fn()} />);
  await waitFor(() => expect(fetcher).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByRole("button",{name:"Dictate message"})).toBeNull());
  settings.settings.enabled = true;
  fireEvent(window,new Event("pageshow"));
  await screen.findByRole("button",{name:"Dictate message"});
});

// @covers FR-01.38
it("keeps only one recorder active and releases its lock when the dialog closes", async () => {
  const {unmount}=render(<><DictationControl label="title" onText={vi.fn()} /><DictationControl label="description" onText={vi.fn()} /></>);
  fireEvent.click(await screen.findByRole("button",{name:"Dictate title"}));
  await screen.findByRole("button",{name:"Stop recording"});
  fireEvent.click(screen.getByRole("button",{name:"Dictate description"}));
  expect(await screen.findByText("Finish the other recording first.")).toBeVisible();
  expect(microphone).toHaveBeenCalledTimes(1);
  unmount();
  expect(stopped).toHaveBeenCalled();
  render(<DictationControl label="description" onText={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button",{name:"Dictate description"}));
  await screen.findByRole("button",{name:"Stop recording"});
  expect(microphone).toHaveBeenCalledTimes(2);
});

// @covers FR-01.38
it("retains an oversized title transcript so it can be edited without uploading again", async () => {
  const long = "word ".repeat(60);
  fetcher.mockImplementation((url: string) => Promise.resolve(url.includes("/settings/") ? new Response(JSON.stringify({ data: settings })) : answer(long)));
  function Title() { const [title,setTitle] = useState("Draft"); return <TitleFieldFragment title={title} setTitle={setTitle} />; }
  render(<Title />);
  fireEvent.click(await screen.findByRole("button",{name:"Dictate title"}));
  fireEvent.click(await screen.findByRole("button",{name:"Stop recording"}));
  const recovery=await screen.findByLabelText("Edit dictated title");
  expect(recovery).toHaveValue(long);
  expect(screen.getByLabelText("Title")).toHaveValue("Draft");
  fireEvent.change(recovery,{target:{value:"shortened"}});
  fireEvent.click(screen.getByRole("button",{name:"Retry"}));
  await waitFor(()=>expect(screen.getByLabelText("Title")).toHaveValue("Draft shortened"));
  expect(fetcher.mock.calls.filter(([url])=>url === "/api/dictation")).toHaveLength(1);
});

// @covers FR-01.86
it("recovers cross-device enablement from composer intent without reload or polling", async () => {
  settings.settings.enabled = false;
  harness();
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(screen.queryByRole("button",{name:"Dictate message"})).toBeNull());
  settings.settings.enabled = true;
  const input=screen.getByRole("textbox");
  fireEvent.pointerDown(input);
  await screen.findByRole("button",{name:"Dictate message"});
  expect(fetcher).toHaveBeenCalledTimes(2);
  fireEvent.pointerDown(input);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

// @covers FR-01.86
it("does not swallow a keyboard intent within the readiness cooldown", async () => {
  const clock=vi.spyOn(Date,"now").mockReturnValue(Date.now()+3000);
  try {
    settings.settings.enabled=false;
    harness();
    await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(1));
    await waitFor(()=>expect(screen.queryByRole("button",{name:"Dictate message"})).toBeNull());
    const input=screen.getByRole("textbox");
    fireEvent.pointerDown(input);
    await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(2));
    settings.settings.enabled=true;
    fireEvent.input(input,{target:{value:"still editing"}});
    clock.mockReturnValue(Date.now()+2001);
    await waitFor(()=>expect(screen.getByRole("button",{name:"Dictate message"})).toBeVisible(),{timeout:6000});
  } finally { clock.mockRestore(); }
});

// @covers FR-01.86
it("does not poll while a user continuously types with dictation disabled", async () => {
  let now=Date.now()+30_000;
  const clock=vi.spyOn(Date,"now").mockImplementation(()=>now);
  try {
    settings.settings.enabled=false;
    harness();
    await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(1));
    await waitFor(()=>expect(screen.queryByRole("button",{name:"Dictate message"})).toBeNull());
    const field=screen.getByRole("textbox");
    fireEvent.input(field,{target:{value:"first"}});
    await waitFor(()=>expect(fetcher).toHaveBeenCalledTimes(2));
    for(let i=0;i<20;i++) {
      now+=500;
      fireEvent.input(field,{target:{value:"continuous text "+i}});
    }
    expect(fetcher).toHaveBeenCalledTimes(2);
  } finally {clock.mockRestore();}
});
