import { describe, expect, it } from "vitest";

import { splitLinks } from "./splitLinks";

const links = (t: string) => splitLinks(t).filter((p) => p.kind === "link").map((p) => p.text);

describe("splitLinks (user text, R-11)", () => {
  // @covers FR-01.86
  it("a text without an address stays one piece, and the pieces always join back to the text", () => {
    expect(splitLinks("hello there")).toEqual([{ kind: "text", text: "hello there" }]);
    const t = "see https://a.com/x, and (https://b.org/y) ok";
    expect(splitLinks(t).map((p) => p.text).join("")).toBe(t);
  });

  // @covers FR-01.86
  it("takes http and https addresses, with a query string and a fragment", () => {
    expect(links("go to https://example.com/a?x=1&y=2#frag now")).toEqual(["https://example.com/a?x=1&y=2#frag"]);
    expect(links("http://localhost:3000/p")).toEqual(["http://localhost:3000/p"]);
  });

  // @covers FR-01.86
  it("leaves trailing . , ) ! ? out of the address", () => {
    for (const tail of [".", ",", ")", "!", "?"]) expect(links(`look https://example.com/a${tail}`)).toEqual(["https://example.com/a"]);
    expect(links("end: https://example.com/a.).")).toEqual(["https://example.com/a"]);
  });

  // @covers FR-01.86
  it("an address in brackets loses the closing bracket, balanced brackets inside stay", () => {
    expect(links("(https://example.com/a)")).toEqual(["https://example.com/a"]);
    expect(links("[https://example.com/a]")).toEqual(["https://example.com/a"]);
    expect(links("https://en.wikipedia.org/wiki/Foo_(bar)")).toEqual(["https://en.wikipedia.org/wiki/Foo_(bar)"]);
    expect(links("(see https://en.wikipedia.org/wiki/Foo_(bar))")).toEqual(["https://en.wikipedia.org/wiki/Foo_(bar)"]);
  });

  // @covers FR-01.86
  it("everything that is not http or https stays text", () => {
    for (const t of ["javascript:alert(1)", "file:///etc/passwd", "ftp://x.org/a", "www.example.com", "https://", "mailto:a@b.c", "xhttps://a.com"]) expect(links(t)).toEqual([]);
  });

  // @covers FR-01.86
  it("two addresses in one text and one on its own line", () => {
    expect(links("https://a.com and\nhttps://b.com/z")).toEqual(["https://a.com", "https://b.com/z"]);
  });
});

describe("splitLinks on long input", () => {
  // @covers FR-01.86
  it("100,000 closing brackets after an address finish in one pass and give the right split", () => {
    const text = "see https://a" + ")".repeat(100_000);
    const t0 = Date.now();
    const pieces = splitLinks(text);
    expect(Date.now() - t0).toBeLessThan(500);
    expect(pieces).toEqual([{ kind: "text", text: "see " }, { kind: "link", text: "https://a", href: "https://a" }, { kind: "text", text: ")".repeat(100_000) }]);
  });
});
