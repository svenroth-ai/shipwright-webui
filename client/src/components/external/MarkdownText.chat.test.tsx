/*
 * MarkdownText inside the chat context (FR-01.86: AC-11, E-15, E-16).
 */
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

vi.mock("./SmartViewer/MermaidRenderer", () => ({ MermaidRenderer: () => <div data-testid="mermaid-mock" /> }));

import { ChatMarkdownContext, MarkdownText } from "./MarkdownText";

const FENCE = "```ts\nconst a = 1;\n```";
const BARE = "```\nplain text\nline two\n```";
const MERMAID = "```mermaid\ngraph TD; A-->B\n```";

describe("MarkdownText outside the chat", () => {
  // @covers FR-01.86
  it("renders byte-identical with and without the (off) context and shows no copy button", () => {
    const doc = `# T\n\n${FENCE}\n\n${BARE}\n\n![pic](https://example.com/a.png)\n`;
    const a = render(<MarkdownText text={doc} />);
    const plain = a.container.innerHTML;
    a.unmount();
    const b = render(<ChatMarkdownContext.Provider value={false}><MarkdownText text={doc} /></ChatMarkdownContext.Provider>);
    expect(b.container.innerHTML).toBe(plain);
    expect(screen.queryByTestId("chat-code-copy")).toBeNull();
    expect(b.container.querySelector("img")).not.toBeNull();
  });
});

describe("MarkdownText in the chat", () => {
  const chat = (text: string) => render(<ChatMarkdownContext.Provider value={true}><MarkdownText text={text} /></ChatMarkdownContext.Provider>);

  // @covers FR-01.86
  it("every fence, labelled or not, has a copy button that copies its text; Mermaid has none", async () => {
    const write = vi.fn(async () => undefined);
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: write } });
    chat(`${FENCE}\n\n${BARE}\n\n${MERMAID}`);
    const buttons = screen.getAllByTestId("chat-code-copy");
    expect(buttons).toHaveLength(2);
    expect(screen.getByTestId("mermaid-mock")).toBeInTheDocument();
    fireEvent.click(buttons[0]!);
    await waitFor(() => expect(write).toHaveBeenCalledWith("const a = 1;"));
    await waitFor(() => expect(buttons[0]).toHaveAttribute("data-state", "copied"));
    fireEvent.click(buttons[1]!);
    await waitFor(() => expect(write).toHaveBeenLastCalledWith("plain text\nline two"));
  });

  // @covers FR-01.86
  it("a fence is ONE block with a header row inside: language label left, copy button right, no inner frame", () => {
    const { container } = chat(`${FENCE}\n\n${BARE}`);
    const blocks = container.querySelectorAll('[data-testid="chat-codeblock"]');
    expect(blocks).toHaveLength(2);
    const [first, second] = Array.from(blocks);
    const head = first!.querySelector(".chat-code-head")!;
    expect(head.children[0]).toHaveAttribute("data-testid", "chat-code-lang");
    expect(head.children[0]!.textContent).toBe("ts");
    expect(head.children[1]).toHaveAttribute("data-testid", "chat-code-copy");
    expect(second!.querySelector('[data-testid="chat-code-lang"]')!.textContent).toBe("");
    for (const b of Array.from(blocks)) {
      expect(b.children).toHaveLength(2); // header + pre, nothing else
      expect(b.querySelector('[data-testid="fenced-code"]')).toBeNull(); // not the framed FencedCodeBlock
      expect(b.querySelector("pre pre")).toBeNull();
    }
  });

  // @covers FR-01.86
  it("a failed copy is shown", async () => {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: vi.fn(async () => { throw new Error("denied"); }) } });
    document.execCommand = vi.fn(() => false) as never;
    chat(FENCE);
    fireEvent.click(screen.getByTestId("chat-code-copy"));
    await waitFor(() => expect(screen.getByTestId("chat-code-copy")).toHaveAttribute("data-state", "failed"));
  });

  // @covers FR-01.86
  it("an image is a link, never an element the browser would fetch", () => {
    const { container } = chat("![a cat](https://example.com/cat.png)");
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByRole("link", { name: "a cat" })).toHaveAttribute("href", "https://example.com/cat.png");
  });

  // @covers FR-01.86
  it("raw HTML stays off and a half-received fence renders without an error", () => {
    const { container } = chat("<script>alert(1)</script> hello\n\n```ts\nconst half = ");
    expect(container.querySelector("script")).toBeNull();
    expect(container.textContent).toContain("const half =");
  });
});
