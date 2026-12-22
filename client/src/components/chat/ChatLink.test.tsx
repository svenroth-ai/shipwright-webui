import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ChatMarkdownContext } from "../external/chatMarkdown";
import { MarkdownText } from "../external/MarkdownText";

const show = (text: string) => render(<ChatMarkdownContext.Provider value><MarkdownText text={text} /></ChatMarkdownContext.Provider>);

describe("links in Claude's reply (E-4, R-11)", () => {
  // @covers FR-01.86
  it("http, https and mailto addresses are links that open in a new tab", () => {
    show("[a](https://example.com) [b](http://example.org) [c](mailto:x@y.z)");
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual(["https://example.com", "http://example.org", "mailto:x@y.z"]);
    for (const l of links) { expect(l).toHaveAttribute("target", "_blank"); expect(l.getAttribute("rel")).toContain("noopener"); }
  });

  // @covers FR-01.86
  it("an unknown scheme, a relative path and a bare fragment are plain text, never an <a>", () => {
    show("[weird](foo://bar) [rel](./x.md) [top](#top) [js](javascript:alert(1))");
    expect(screen.queryAllByRole("link")).toHaveLength(0);
    expect(document.querySelector("a")).toBeNull();
    expect(screen.getAllByTestId("chat-link-text").map((e) => e.textContent)).toEqual(["weird", "rel", "top", "js"]);
  });

  // @covers FR-01.86
  it("outside the chat the renderer is unchanged: a relative link is still an anchor", () => {
    render(<MarkdownText text="[rel](./x.md)" />);
    expect(screen.getByRole("link")).toHaveAttribute("href", "./x.md");
  });
});

describe("links in the user's own message (E-5)", () => {
  // @covers FR-01.86
  it("an address becomes a link that opens in a new tab, the rest stays text", async () => {
    const { UserText } = await import("./UserText");
    const { container } = render(<UserText text="see https://example.com/a, ok <b>x</b> javascript:alert(1)" />);
    const a = screen.getByTestId("chat-user-link");
    expect(a).toHaveAttribute("href", "https://example.com/a");
    expect(a).toHaveAttribute("target", "_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(container.textContent).toBe("see https://example.com/a, ok <b>x</b> javascript:alert(1)");
    expect(container.querySelectorAll("a")).toHaveLength(1);
    expect(container.querySelector("b")).toBeNull();
  });
});
