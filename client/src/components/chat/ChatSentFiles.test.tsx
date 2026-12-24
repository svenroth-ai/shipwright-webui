/*
 * The pictures Claude sent are a row of their own; a step's returned pictures show in its detail (FR-01.86).
 */
import { fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";

import type { ChatItem } from "../../types/chatWire";
import { StepSelectionProvider } from "../external/stepDetailSlot";
import { ChatFeed } from "./ChatFeed";
import { ChatOlderSections } from "./ChatOlder";
import { ChatSentFiles } from "./ChatSentFiles";
import { buildFeed } from "./chatGroups";
import { ImagePreviews, pictureUrl } from "./chatImages";
import { applyFrame, INITIAL_CHAT_STATE, socketOpened } from "./chatReducer";
import { StepDetail } from "./StepDetail";

type Tool = Extract<ChatItem, { kind: "tool" }>;
const name = (n: number) => `${String(n).padStart(32, "0")}.png`;
const tool = (id: string, over: Partial<Tool> = {}): Tool => ({ kind: "tool", id, name: "Bash", input: { command: id }, status: "done", result: "ok", ...over });
const sendStep = (over: Partial<Tool> = {}) => tool("s1", { name: "SendUserFile", sent: [{ name: "shot.png", file: name(1) }, { name: "notes.txt" }], caption: "Look", ...over });
const previews = new ImagePreviews("t1");
const show = (item: Tool) => render(<ChatSentFiles item={item} previews={previews} />);

describe("the feed rows", () => {
  // @covers FR-01.86
  it("puts the sent files right after their step's group and starts a new group for the next step", () => {
    const rows = buildFeed([tool("a"), sendStep(), tool("n", { status: "running" })]);
    expect(rows.map((r) => [r.type, r.key])).toEqual([["activity", "a"], ["sent", "sent:s1"], ["activity", "n"]]);
    expect(rows[0]).toMatchObject({ items: [{ id: "a" }, { id: "s1" }] });
  });

  // @covers FR-01.86
  it("shows nothing until sent exists; the patch that brings it adds the row", () => {
    const meta = { taskId: "t1", status: "idle" as const, model: null, mode: null, sessionId: null, unknownLines: 0 };
    let state = applyFrame(socketOpened(INITIAL_CHAT_STATE), { type: "snapshot", seq: 0, meta, items: [sendStep({ sent: undefined, caption: undefined }), tool("n")] });
    expect(buildFeed(state.items).map((r) => r.type)).toEqual(["activity"]);
    state = applyFrame(state, { type: "item_updated", seq: 1, id: "s1", kind: "tool", patch: { sent: [{ name: "shot.png", file: name(1) }] } });
    expect(buildFeed(state.items).map((r) => r.type)).toEqual(["activity", "sent", "activity"]);
  });

  // @covers FR-01.86
  it("stays on screen while the next step runs, whose group lives in the block below", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <StepSelectionProvider scope="t1">
          <ChatFeed items={[sendStep(), tool("n", { status: "running", result: undefined })]} running ready active previews={previews} onAnswer={() => undefined} onPlan={() => undefined} />
        </StepSelectionProvider>
      </QueryClientProvider>,
    );
    expect(screen.getByTestId("chat-sent")).toBeVisible();
    expect(screen.getByTestId("chat-image-open")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it("shows them in the older sections too", () => {
    render(<ChatOlderSections pages={[[sendStep()]]} previews={previews} />);
    expect(within(screen.getByTestId("chat-older-section")).getByTestId("chat-sent")).toBeInTheDocument();
  });
});

describe("sent files", () => {
  // @covers FR-01.86
  it("shows a lazy thumbnail from the picture route, a name line for another file and the caption; selecting opens it large", () => {
    show(sendStep());
    const img = screen.getByTestId("chat-image-open").querySelector("img")!;
    expect(img).toHaveAttribute("src", `/api/chat/t1/picture/${name(1)}`);
    expect(img).toHaveAttribute("loading", "lazy");
    expect(img).toHaveAttribute("decoding", "async");
    expect(img).toHaveAttribute("alt", "shot.png");
    expect(screen.getByTestId("chat-sent-name")).toHaveTextContent("notes.txt");
    expect(screen.getByTestId("chat-sent-caption")).toHaveTextContent("Look");
    fireEvent.click(screen.getByTestId("chat-image-open"));
    expect(screen.getByTestId("chat-image-large")).toHaveAttribute("src", `/api/chat/t1/picture/${name(1)}`);
  });

  // @covers FR-01.86
  it("puts the caption directly under the pictures, before the name line of a file without a picture", () => {
    show(sendStep());
    const caption = screen.getByTestId("chat-sent-caption");
    expect(screen.getByTestId("chat-image-open").compareDocumentPosition(caption) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(caption.compareDocumentPosition(screen.getByTestId("chat-sent-name")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  // @covers FR-01.86
  it("shows at most 8 pictures and says how many more", () => {
    show(sendStep({ sent: Array.from({ length: 11 }, (_, n) => ({ name: `${n}.png`, file: name(n) })) }));
    expect(screen.getAllByTestId("chat-image-open")).toHaveLength(8);
    expect(screen.getByTestId("chat-sent-more")).toHaveTextContent("+3");
  });

  // @covers FR-01.86
  it("a picture that cannot be loaded becomes a line with its name", () => {
    show(sendStep({ sent: [{ name: "shot.png", file: name(1) }] }));
    fireEvent.error(screen.getByTestId("chat-image-open").querySelector("img")!);
    expect(screen.queryByTestId("chat-image-open")).toBeNull();
    expect(screen.getByTestId("chat-sent-name")).toHaveTextContent("shot.png");
  });

  // @covers FR-01.86
  it("asks only for a name a stored picture can have", () => {
    expect(pictureUrl("t1", "../../x.png")).toBeUndefined();
    expect(pictureUrl(undefined, name(1))).toBeUndefined();
  });
});

describe("returned pictures in the step's detail", () => {
  const detail = (item: Tool, taskId: string | undefined = "t1") => render(<QueryClientProvider client={new QueryClient()}><StepDetail item={item} taskId={taskId} onClose={() => undefined} /></QueryClientProvider>);

  // @covers FR-01.86
  it("stand above the text result; one that is not held or fails says a picture was here", () => {
    detail(tool("r1", { name: "Read", result: "[image]\n[image]", resultPictures: [name(2), null] }));
    const box = screen.getByTestId("chat-result-pictures");
    expect(box.compareDocumentPosition(screen.getByTestId("chat-step-output")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(box).getByRole("img")).toHaveAttribute("src", `/api/chat/t1/picture/${name(2)}`);
    expect(screen.getAllByTestId("chat-picture-gone")).toHaveLength(1);
    fireEvent.error(within(box).getByRole("img"));
    expect(screen.getAllByTestId("chat-picture-gone")).toHaveLength(2);
    expect(screen.getAllByTestId("chat-picture-gone")[0]).toHaveTextContent("A picture was here.");
  });

  // @covers FR-01.86
  it("a step without pictures has no such block", () => {
    detail(tool("r2"));
    expect(screen.queryByTestId("chat-result-pictures")).toBeNull();
    expect(screen.queryByTestId("chat-result-pictures-label")).toBeNull();
  });

  // @covers FR-01.86
  it("carry a label of their own above them, by their number", () => {
    const one = detail(tool("r3", { name: "Read", result: "[image]", resultPictures: [name(2)] }));
    const label = screen.getByTestId("chat-result-pictures-label");
    expect(label).toHaveTextContent(/^Picture$/);
    expect(label.compareDocumentPosition(screen.getByTestId("chat-result-pictures")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    one.unmount();
    detail(tool("r4", { name: "Read", result: "[image]\n[image]", resultPictures: [name(2), null] }));
    expect(screen.getByTestId("chat-result-pictures-label")).toHaveTextContent(/^Pictures$/);
  });
});

describe("a picture that failed to load", () => {
  const feed = (ready: boolean, items: ChatItem[], older?: ChatItem[]) => (
    <QueryClientProvider client={client}>
      <StepSelectionProvider scope="t1">
        <ChatFeed items={items} running={false} ready={ready} active previews={previews} onAnswer={() => undefined} onPlan={() => undefined} {...(older ? { older: { pages: [older], before: null, status: "idle", load: () => undefined, beforeCommit: { current: () => undefined } } as never } : {})} />
      </StepSelectionProvider>
    </QueryClientProvider>
  );
  const client = new QueryClient();
  const only = () => sendStep({ sent: [{ name: "shot.png", file: name(1) }] });
  const fail = () => fireEvent.error(screen.getByTestId("chat-image-open").querySelector("img")!);
  const reconnect = (rerender: (ui: React.ReactElement) => void, ui: (ready: boolean) => React.ReactElement) => {
    rerender(ui(false));
    expect(screen.queryByTestId("chat-image-open")).toBeNull(); // not asked for while the chat is away
    rerender(ui(true));
  };

  // @covers FR-01.86
  it("is asked for once more when the chat is ready again after a reconnect", () => {
    const items = [only()];
    const view = render(feed(true, items));
    fail();
    reconnect(view.rerender, (ready) => feed(ready, items));
    expect(screen.getByTestId("chat-image-open").querySelector("img")).toHaveAttribute("src", `/api/chat/t1/picture/${name(1)}`);
    expect(screen.queryByTestId("chat-sent-name")).toBeNull();
  });

  // @covers FR-01.86
  it("is asked for once more in an open step detail too", () => {
    const items = [tool("r1", { name: "Read", resultPictures: [name(3)] })];
    const view = render(feed(true, items));
    fireEvent.click(screen.getByTestId("chat-activity").querySelector(".chat-act-line") as HTMLElement);
    fireEvent.click(screen.getByTestId("chat-step").querySelector(".chat-step-btn") as HTMLElement);
    fail();
    expect(screen.getByTestId("chat-picture-gone")).toBeInTheDocument();
    reconnect(view.rerender, (ready) => feed(ready, items));
    expect(screen.getByRole("button", { name: "Returned picture 1" })).toBeInTheDocument();
    expect(screen.queryByTestId("chat-picture-gone")).toBeNull();
  });

  // @covers FR-01.86
  it("is asked for once more in an older section too", () => {
    const older = [only()];
    const view = render(feed(true, [], older));
    fail();
    reconnect(view.rerender, (ready) => feed(ready, [], older));
    expect(screen.getByTestId("chat-image-open")).toBeInTheDocument();
  });
});

describe("the names of the picture buttons", () => {
  // @covers FR-01.86
  it("a sent picture is named after its file", () => {
    show(sendStep({ sent: [{ name: "start.png", file: name(1) }, { name: "end.png", file: name(2) }] }));
    expect(screen.getByRole("button", { name: "Open image start.png" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Open image end.png" })).toBeInTheDocument();
  });

  // @covers FR-01.86
  it("returned pictures are numbered", () => {
    render(<QueryClientProvider client={new QueryClient()}><StepDetail item={tool("r1", { resultPictures: [name(1), name(2)] })} taskId="t1" onClose={() => undefined} /></QueryClientProvider>);
    expect(screen.getByRole("button", { name: "Returned picture 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Returned picture 2" })).toBeInTheDocument();
  });
});
