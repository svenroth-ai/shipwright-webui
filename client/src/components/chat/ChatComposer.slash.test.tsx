/*
 * ChatComposer, the command list above the field (FR-01.86, unit 3b: AC-1..AC-5, E-12..E-15).
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ChatCommand, ChatMeta } from "../../types/chatWire";
import { ChatComposer } from "./ChatComposer";
import { ImagePreviews } from "./chatImages";
import { useChatDraft } from "./useChatDraft";

const meta: ChatMeta = { taskId: "t", status: "idle", model: null, mode: null, sessionId: null, unknownLines: 0 };
const cmd = (name: string, kind: ChatCommand["kind"], over: Partial<ChatCommand> = {}): ChatCommand => ({ name, description: `about ${name}`, argumentHint: "", kind, ...over });
const COMMANDS = [cmd("compact", "builtin", { argumentHint: "[focus]" }), cmd("context", "builtin"), cmd("my-skill", "skill"), cmd("local", "project")];

function Harness({ commands = COMMANDS, onSend }: { commands?: ChatCommand[]; onSend: () => void }) {
  const draft = useChatDraft("t1", new ImagePreviews());
  return <ChatComposer draft={draft} meta={meta} commands={commands} ready sending={false} onSend={onSend} onStop={vi.fn()} onCancelStart={vi.fn()} onModel={vi.fn()} onMode={vi.fn()} />;
}
const input = () => screen.getByTestId("chat-input") as HTMLTextAreaElement;
const type = (text: string) => fireEvent.change(input(), { target: { value: text } });
const key = (k: string, init: Record<string, unknown> = {}) => fireEvent.keyDown(input(), { key: k, ...init });
const names = () => screen.queryAllByTestId("chat-command-name").map((n) => n.textContent);
const coarse = (on: boolean, phone = true) => { window.matchMedia = ((q: string) => ({ matches: on && (q.includes("coarse") || (phone && q.includes("max-width: 640px"))), media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never; };

beforeEach(() => coarse(false));
afterEach(() => vi.restoreAllMocks());

describe("opening and narrowing (AC-1, AC-2)", () => {
  // @covers FR-01.86
  it("a slash as the first character opens a list with a kind label per entry, hint and description", () => {
    render(<Harness onSend={vi.fn()} />);
    expect(screen.queryByTestId("chat-commands")).toBeNull();
    type("/");
    expect(screen.getByRole("listbox")).toBeInTheDocument();
    expect(names()).toEqual(["/compact", "/context", "/local", "/my-skill"]);
    expect(screen.getAllByTestId("chat-command-kind").map((k) => k.textContent)).toEqual(["built-in", "built-in", "project", "skill"]);
    expect(screen.getByText("[focus]")).toBeInTheDocument();
    expect(screen.getByText("about compact")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it("shows only names that contain the typed text, starting names first, and closes on no match, a space or a line break", () => {
    render(<Harness onSend={vi.fn()} />);
    type("/o");
    expect(names()).toEqual(["/compact", "/context", "/local"]);
    type("/co");
    expect(names()).toEqual(["/compact", "/context"]);
    type("/zzz");
    expect(screen.queryByTestId("chat-commands")).toBeNull();
    type("/co ");
    expect(screen.queryByTestId("chat-commands")).toBeNull();
    type("/co\nmore");
    expect(screen.queryByTestId("chat-commands")).toBeNull();
    type("hello /");
    expect(screen.queryByTestId("chat-commands")).toBeNull();
  });

  // @covers FR-01.86
  it("never opens when no commands are known", () => {
    render(<Harness commands={[]} onSend={vi.fn()} />);
    type("/");
    expect(screen.queryByTestId("chat-commands")).toBeNull();
  });

  // @covers FR-01.86
  it("renders names, hints and descriptions as plain text, markup included (E-15)", () => {
    const evil = cmd("evil", "skill", { description: "<img src=x onerror=alert(1)> <b>bold</b>", argumentHint: "<script>x</script>" });
    const { container } = render(<Harness commands={[evil]} onSend={vi.fn()} />);
    type("/");
    expect(screen.getByText("<img src=x onerror=alert(1)> <b>bold</b>")).toBeInTheDocument();
    expect(container.querySelector("img, script, b")).toBeNull();
  });

  // @covers FR-01.86
  it("is a listbox of options, and the field points at the list and the highlighted option while it is open (E-12)", () => {
    render(<Harness onSend={vi.fn()} />);
    expect(input()).not.toHaveAttribute("role", "combobox"); // a text box keeps its own role
    expect(input()).not.toHaveAttribute("aria-controls");
    expect(input()).toHaveAttribute("aria-autocomplete", "list");
    type("/");
    const list = screen.getByRole("listbox");
    expect(screen.getAllByRole("option")).toHaveLength(4);
    expect(input()).not.toHaveAttribute("aria-expanded");
    expect(input()).not.toHaveAttribute("role", "combobox");
    expect(input()).toHaveAttribute("aria-autocomplete", "list");
    expect(list).toHaveAccessibleName("Commands");
    expect(input()).toHaveAttribute("aria-controls", list.id);
    expect(input().getAttribute("aria-activedescendant")).toBe(screen.getAllByRole("option")[0]?.id);
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    // in the layout flow, directly before the input box inside the composer
    expect(list.nextElementSibling?.classList.contains("chat-box")).toBe(true);
    expect(list.style.position).toBe("");
  });
});

describe("picking (AC-3, E-14)", () => {
  // @covers FR-01.86
  it.each([["Enter", {}], ["Tab", {}]])("%s picks the highlighted entry, keeps the focus and sends nothing", (k, init) => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    type("/co");
    input().focus();
    expect(key(k, init)).toBe(false); // default prevented
    expect(input().value).toBe("/compact ");
    expect(document.activeElement).toBe(input());
    expect(screen.queryByTestId("chat-commands")).toBeNull();
    expect(onSend).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("a click or tap picks the entry, never moves the focus (mousedown is prevented) and sends nothing", () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    type("/");
    input().focus();
    const option = screen.getAllByTestId("chat-command")[3] as HTMLElement;
    expect(fireEvent.mouseDown(option)).toBe(false);
    fireEvent.click(option);
    expect(input().value).toBe("/my-skill ");
    expect(document.activeElement).toBe(input());
    expect(onSend).not.toHaveBeenCalled();
  });

  // @covers FR-01.86
  it("on a touch device Enter picks while the list is open, and still inserts a line break once it is closed", () => {
    coarse(true);
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    type("/co");
    key("Enter");
    expect(input().value).toBe("/compact ");
    expect(onSend).not.toHaveBeenCalled();
    expect(key("Enter")).toBe(true); // closed: the browser inserts the break, as before
  });

  // @covers FR-01.86
  it("the commit Enter right after compositionend does not pick from the list, a later one does; key code 229 alone holds nothing back", async () => {
    render(<Harness onSend={vi.fn()} />);
    type("/co");
    fireEvent.compositionStart(input());
    key("Enter", { isComposing: true });
    fireEvent.compositionEnd(input());
    key("Enter");
    expect(input().value).toBe("/co");
    expect(screen.getByTestId("chat-commands")).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 5));
    key("Enter", { keyCode: 229 }); // no composition seen: a plain Enter
    expect(input().value).toBe("/compact ");
  });

  // @covers FR-01.86
  it("while the input method is composing nothing is intercepted", () => {
    const onSend = vi.fn();
    render(<Harness onSend={onSend} />);
    type("/co");
    key("Enter", { isComposing: true });
    key("ArrowDown", { isComposing: true });
    key("Escape", { isComposing: true });
    expect(input().value).toBe("/co");
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
    expect(screen.getByTestId("chat-commands")).toBeInTheDocument();
  });
});

describe("arrow keys and Escape (AC-4, E-13)", () => {
  // @covers FR-01.86
  it("the arrow keys move the highlight and wrap around", () => {
    render(<Harness onSend={vi.fn()} />);
    type("/");
    const selected = () => screen.getAllByRole("option").findIndex((o) => o.getAttribute("aria-selected") === "true");
    key("ArrowDown");
    expect(selected()).toBe(1);
    key("ArrowDown"); key("ArrowDown");
    expect(selected()).toBe(3);
    key("ArrowDown");
    expect(selected()).toBe(0);
    key("ArrowUp");
    expect(selected()).toBe(3);
    key("Enter");
    expect(input().value).toBe("/my-skill ");
  });

  // @covers FR-01.86
  it("the highlight returns to the top when the typed text changes", () => {
    render(<Harness onSend={vi.fn()} />);
    type("/");
    key("ArrowDown");
    type("/c");
    expect(screen.getAllByRole("option")[0]).toHaveAttribute("aria-selected", "true");
  });

  // @covers FR-01.86
  it("Escape closes the list, keeps the text, is prevented and stopped, and Enter then sends as usual", () => {
    const onSend = vi.fn();
    const outer = vi.fn();
    window.addEventListener("keydown", outer);
    render(<Harness onSend={onSend} />);
    type("/co");
    expect(key("Escape")).toBe(false);
    window.removeEventListener("keydown", outer);
    expect(outer).not.toHaveBeenCalled();
    expect(screen.queryByTestId("chat-commands")).toBeNull();
    expect(input().value).toBe("/co");
    key("Enter");
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  // @covers FR-01.86
  it("stays closed while the text keeps matching and opens again once it stopped matching or the field was emptied", () => {
    render(<Harness onSend={vi.fn()} />);
    type("/co");
    key("Escape");
    type("/com");
    expect(screen.queryByTestId("chat-commands")).toBeNull();
    type("/com ");
    type("/co");
    expect(screen.getByTestId("chat-commands")).toBeInTheDocument();
    key("Escape");
    type("");
    type("/");
    expect(screen.getByTestId("chat-commands")).toBeInTheDocument();
  });

  // @covers FR-01.86
  it("Escape with the list closed is left alone", () => {
    render(<Harness onSend={vi.fn()} />);
    type("hello");
    expect(key("Escape")).toBe(true);
  });
});
