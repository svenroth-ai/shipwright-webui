/*
 * Text of a Shipwright 2.0 project is shown, never run: each place that renders it, with hostile input.
 * A 1.0 project renders as before. Invented text only.
 */
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";

import { buildFeed } from "../chat/chatGroups";
import { MarkdownText } from "./MarkdownText";
import { MarkdownEditorModal } from "./SmartViewer/MarkdownEditorModal";
import { SmartViewer } from "./SmartViewer";
import { DocumentMarkdown } from "./SmartViewer/DocumentMarkdown";
import { buildHtmlSrcDoc } from "./SmartViewer/HtmlRenderer";
import { InertContentContext, InertForProject } from "./inertContent";

vi.mock("./SmartViewer/MermaidRenderer", () => ({ MermaidRenderer: () => <div data-testid="drawn" /> }));

const HOSTILE = [
  '```mermaid\nflowchart TD\n A@{ img: "https://example.invalid/node" }\n```',
  '```mermaid\n%%{init: {"themeCSS": "svg{background:url(https://example.invalid/css)}"}}%%\nflowchart TD\n A\n```',
  "![a chart](https://example.invalid/pixel.png)",
  "![](https://example.invalid/bare.png)",
].join("\n\n");
const HTML = [
  '<img src="https://example.invalid/html.png" alt="from html">',
  '<picture><source srcset="https://example.invalid/set.png"><img src="https://example.invalid/pic.png"></picture>',
  '<video src="https://example.invalid/v" poster="https://example.invalid/p"></video><audio src="https://example.invalid/a"></audio>',
  '<iframe src="https://example.invalid/f"></iframe><object data="https://example.invalid/o"></object><embed src="https://example.invalid/e">',
  '<link rel="stylesheet" href="https://example.invalid/l"><style>body{background:url(https://example.invalid/s)}</style>',
  '<div style="background:url(https://example.invalid/d)">styled</div><table background="https://example.invalid/t"><tbody><tr><td>cell</td></tr></tbody></table>',
  '<svg><image href="https://example.invalid/svg" /></svg><input type="image" src="https://example.invalid/i">',
].join("\n\n");
const LOADS = "img, source, video, audio, iframe, object, embed, link, style, svg image, [style], [background], [srcset], [poster]";

const fetched = vi.fn(async (url: string) => {
  if (String(url).endsWith("/projects")) {
    const data = [{ id: "two", settings: { shipwrightVersion: "2.0" } }, { id: "one", settings: {} }];
    return new Response(JSON.stringify({ data }));
  }
  if (String(url).includes("markdown") || String(url).includes("fingerprint")) {
    return new Response(JSON.stringify({ text: HOSTILE, content: HOSTILE, fingerprint: "f" }), { headers: { etag: "f" } });
  }
  const text = String(url).includes(".mmd") ? "flowchart TD\n A" : HOSTILE;
  return new Response(text, { headers: { "content-type": "text/plain", "content-length": String(text.length) } });
});
beforeEach(() => vi.stubGlobal("fetch", fetched));
afterEach(() => {
  vi.unstubAllGlobals();
  fetched.mockClear();
});

const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const show = (node: ReactNode) => {
  const qc = client();
  const view = render(<QueryClientProvider client={qc}><MemoryRouter>{node}</MemoryRouter></QueryClientProvider>);
  return { ...view, projectsRead: () => waitFor(() => expect(qc.getQueryState(["projects"])?.status ?? "none").toBe("success")) };
};
const inert = (node: ReactNode) => <InertContentContext.Provider value={true}>{node}</InertContentContext.Provider>;
const nothingLoads = (root: HTMLElement) => {
  expect(root.querySelectorAll(LOADS)).toHaveLength(0);
  expect(screen.queryByTestId("drawn")).not.toBeInTheDocument();
  expect(fetched.mock.calls.filter(([url]) => String(url).includes("example.invalid"))).toEqual([]);
};
const links = (root: HTMLElement) => [...root.querySelectorAll("a[href]")].map((a) => [a.textContent, a.getAttribute("href")]);

describe("inert text", () => {
  it("MarkdownText: diagrams stay code, images are links with their alt text or address", () => {
    const { container } = show(inert(<MarkdownText text={HOSTILE} />));
    nothingLoads(container);
    expect(container.querySelectorAll("code.language-mermaid")).toHaveLength(2);
    expect(links(container)).toEqual([
      ["a chart", "https://example.invalid/pixel.png"],
      ["https://example.invalid/bare.png", "https://example.invalid/bare.png"],
    ]);
  });

  it("DocumentMarkdown: raw HTML cannot load anything either", () => {
    const { container } = show(inert(<DocumentMarkdown text={`${HOSTILE}\n\n${HTML}`} />));
    nothingLoads(container);
    expect(links(container)).toContainEqual(["from html", "https://example.invalid/html.png"]);
    expect(links(container)).toContainEqual(["https://example.invalid/pic.png", "https://example.invalid/pic.png"]);
  });

  it("DocumentMarkdown: a text nested too deeply is shown plain", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const text = `${">".repeat(300)}x`;
    const { container } = show(inert(<DocumentMarkdown text={text} />));
    expect(container.querySelector("blockquote")).toBeNull();
    expect(container).toHaveTextContent(text);
    vi.mocked(console.error).mockRestore();
  });

  it("outside an inert place both draw and load as before", () => {
    const { container } = show(<><MarkdownText text={HOSTILE} /><DocumentMarkdown text={HOSTILE} /></>);
    expect(screen.getAllByTestId("drawn")).toHaveLength(4);
    expect(container.querySelectorAll("img")).toHaveLength(4);
  });

  it("is inert for a 2.0 project only, and cannot be switched off further down", async () => {
    const view = (id: string) => <InertForProject projectId={id}><DocumentMarkdown text={HOSTILE} /></InertForProject>;
    const two = show(view("two"));
    await two.projectsRead();
    nothingLoads(two.container);
    two.unmount();
    const one = show(view("one"));
    await waitFor(() => expect(one.container.querySelectorAll("img")).toHaveLength(2));
    one.unmount();
    nothingLoads(show(inert(view("one"))).container);
  });

  it("SmartViewer: a 2.0 project's document and diagram file are shown, not drawn", async () => {
    const doc = show(<SmartViewer projectId="two" path="notes.md" />);
    await waitFor(() => expect(screen.getByTestId("document-markdown")).toBeInTheDocument());
    await doc.projectsRead();
    nothingLoads(screen.getByTestId("document-markdown"));
    doc.unmount();
    const diagram = show(<SmartViewer projectId="two" path="flow.mmd" />);
    await waitFor(() => expect(diagram.container).toHaveTextContent("flowchart TD"));
    expect(screen.queryByTestId("drawn")).not.toBeInTheDocument();
  });

  it("the editor opens a 2.0 project's file as text: no diagram, no image", async () => {
    const view = show(<MarkdownEditorModal open onOpenChange={() => undefined} projectId="two" path="notes.md" onSaved={() => undefined} />);
    await view.projectsRead();
    const dialog = await screen.findByTestId("markdown-editor-modal");
    await waitFor(() => expect(dialog).toHaveAttribute("data-phase", "editing"));
    expect(screen.queryByTestId("md-editor-surface")).not.toBeInTheDocument();
    expect(dialog.querySelectorAll("img, source")).toHaveLength(0);
    expect(screen.queryByTestId("drawn")).not.toBeInTheDocument();
  });

  it("an HTML preview of a 2.0 project may load nothing from another host", () => {
    expect(buildHtmlSrcDoc("<p>x</p>", true)).not.toContain("https:");
    expect(buildHtmlSrcDoc("<p>x</p>")).toContain("img-src data: blob: https:");
  });

  it("keeps a 2.0 step group's key when its first step left the kept window", () => {
    const step = (n: number, groupKey?: string) => ({ kind: "tool" as const, id: `sw-turn-${n}`, name: "Read", input: {}, status: "done" as const, ...(groupKey && { groupKey }) });
    const keys = (from: number) => buildFeed([step(from, "sw-turn-group-1"), step(from + 1)]).map((r) => r.key);
    expect(keys(5)).toEqual(["sw-turn-group-1"]);
    expect(keys(6)).toEqual(keys(5));
  });
});
