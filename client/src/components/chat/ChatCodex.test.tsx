/*
 * A Codex chat in the browser (FR-01.86): no control that would do nothing, cards and texts that name Codex, and
 * what else "Allow" covers above a long command.
 */
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { ChatItem, ChatMeta } from "../../types/chatWire";
import { endText, errorText, errorTextWith } from "../../lib/chatRefusalText";
import { ChatComposer } from "./ChatComposer";
import { ChatPermissionCard, permissionPreview } from "./ChatPermissionCard";
import { ChatQuestionCard } from "./ChatQuestionCard";
import { ImagePreviews } from "./chatImages";
import { decisionLine, toolLine } from "./chatToolSummary";
import { useChatDraft } from "./useChatDraft";

type Permission = Extract<ChatItem, { kind: "permission" }>;
const card = (over: Partial<Permission> = {}): Permission => ({ kind: "permission", id: "p", toolName: "Bash", input: { command: "x".repeat(4000), description: "Allows network access to: https h\nIn: /w" }, suggestions: [{}], state: "pending", ...over });

function Composer({ client }: { client?: "codex" }) {
  const meta: ChatMeta = { taskId: "t", status: "idle", model: null, mode: null, sessionId: null, unknownLines: 0, ...(client ? { client } : {}) };
  const noop = () => undefined;
  return <ChatComposer draft={useChatDraft("t1", new ImagePreviews())} meta={meta} ready sending={false} onSend={noop} onStop={noop} onCancelStart={noop} onModel={noop} onMode={noop} />;
}

describe("the message field", () => {
  it("has no model, mode or image control in a Codex chat, and all of them in a Claude chat", () => { // @covers FR-01.86
    window.matchMedia = vi.fn((q: string) => ({ matches: false, media: q, addEventListener: () => undefined, removeEventListener: () => undefined })) as never;
    const claude = render(<Composer />);
    for (const id of ["chat-chip-model", "chat-chip-mode", "chat-attach"]) expect(screen.getByTestId(id)).toBeTruthy();
    claude.unmount();
    render(<Composer client="codex" />);
    for (const id of ["chat-chip-model", "chat-chip-mode", "chat-attach"]) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.getByRole("textbox", { name: "Message Codex..." })).toBeTruthy();
  });
});

describe("a Codex card", () => {
  it("names Codex, and shows the rest above the command", () => { // @covers FR-01.86
    const item = card({ client: "codex" });
    render(<ChatPermissionCard item={item} ready onDecide={() => undefined} />);
    expect(screen.getByText(/^Codex wants to:/)).toBeTruthy();
    expect(screen.getByTestId("chat-permission-covers").textContent).toBe("Allows network access to: https h\nIn: /w");
    expect(screen.getByText("Codex wants to: run a command")).toBeTruthy();
    expect(permissionPreview(item)).toBe("x".repeat(4000).slice(0, permissionPreview(item).length)); // the command alone
    expect(permissionPreview(card()).startsWith("xxx")).toBe(true); // Claude's card is as before
  });

  it("puts Codex's own reason below what is asked, and Claude's above it", () => { // @covers FR-01.86
    const order = (client?: "codex") => {
      const view = render(<ChatPermissionCard item={{ ...card({ description: "Why" }), ...(client ? { client } : {}) }} ready onDecide={() => undefined} />);
      const after = screen.getByTestId("chat-permission-preview").compareDocumentPosition(screen.getByText("Why")) & Node.DOCUMENT_POSITION_FOLLOWING;
      view.unmount();
      return Boolean(after);
    };
    expect(order("codex")).toBe(true);
    expect(order()).toBe(false);
  });

  it.each([
    ["command", "Allow this command for this session"],
    ["host", "Allow this host for this session"],
    ["files", "Allow these files for this session"],
    ["folder", "Allow writing under this folder for this session"],
  ])("offers for a %s request what Codex grants, and Claude's card keeps its words", (scope, words) => { // @covers FR-01.86
    const item = card({ suggestions: [{ type: "codex_session", scope }] });
    const view = render(<ChatPermissionCard item={{ ...item, client: "codex" }} ready onDecide={() => undefined} />);
    expect(screen.getByTestId("chat-permission-remember").textContent).toBe(words);
    view.unmount();
    render(<ChatPermissionCard item={item} ready onDecide={() => undefined} />);
    expect(screen.getByTestId("chat-permission-remember").textContent).toBe("Allow and accept edits for this session");
  });

  it("scrolls only what is asked: every choice stands outside that part", () => { // @covers FR-01.86
    const view = render(<ChatPermissionCard item={card({ client: "codex", description: "Why" })} ready onDecide={() => undefined} />);
    const body = view.container.querySelector(".chat-permission-body")!;
    expect(body.contains(screen.getByTestId("chat-permission-preview"))).toBe(true);
    expect(body.contains(screen.getByText("Why"))).toBe(true);
    for (const id of ["deny", "allow", "remember"]) expect(body.contains(screen.getByTestId(`chat-permission-${id}`))).toBe(false);
    view.unmount();
    expect(render(<ChatPermissionCard item={card()} ready onDecide={() => undefined} />).container.querySelector(".chat-permission-body")).toBeNull();
  });

  it.each([["Delete", "delete files"], ["Rename", "rename files"], ["Edit", "edit files"]])("says what %s does to several files", (toolName, words) => { // @covers FR-01.86
    render(<ChatPermissionCard item={card({ client: "codex", toolName, input: { file_path: "DELETE a\nRENAME b -> c" } })} ready onDecide={() => undefined} />);
    expect(screen.getByText(`Codex wants to: ${words}`)).toBeTruthy();
  });

  it("asks and withdraws as Codex, and names a deleted or renamed file", () => { // @covers FR-01.86
    render(<ChatQuestionCard item={{ kind: "question", id: "q", client: "codex", questions: [{ question: "Which?", options: [] }], state: "pending" }} ready onAnswer={() => undefined} />);
    expect(screen.getByText("Codex asks")).toBeTruthy();
    expect(decisionLine(card({ client: "codex", state: "withdrawn" }))).toBe("Codex withdrew this request");
    expect(decisionLine(card({ state: "withdrawn" }))).toBe("Claude withdrew this request");
    expect(toolLine({ name: "Delete", input: { file_path: "a/gone.ts" }, status: "done" })).toBe("Deleted gone.ts");
  });
});

describe("texts of a Codex chat", () => {
  it("name Codex, except the folder trust, which is Claude's own", () => { // @covers FR-01.86
    expect(endText("bypass_detected", "codex")).toContain("because Codex left");
    expect(endText("process_ended", "codex")).toContain("The Codex process ended");
    expect(errorText("cli_not_found", "codex")).toContain("Codex is not installed");
    expect(errorText("folder_not_trusted", "codex")).toContain("Claude does not trust");
    expect(endText("bypass_detected")).toContain("because Claude left");
  });
});

describe("a Codex chat that has no thread to continue", () => {
  it("says what the server says, and Claude's sentence stays", () => { // @covers FR-01.86
    const server = "The Codex conversation of this task is not known yet. Use the terminal for this task.";
    expect(errorTextWith("no_conversation", server, "codex")).toBe(server);
    expect(errorTextWith("no_conversation", "there is no earlier conversation to resume")).toBe("There is no earlier conversation to continue yet.");
  });
});
