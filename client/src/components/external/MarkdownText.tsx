/*
 * Markdown renderer for assistant text.
 *
 * Stack: react-markdown@10 + remark-gfm@4 + rehype-highlight@7. No raw
 * HTML passthrough (XSS-safe default — `react-markdown` escapes by
 * design unless `rehype-raw` is wired). Code fences over MAX_CODE_LINES
 * are truncated with a "Show more" affordance to keep the transcript
 * scannable; full content is one click away.
 *
 * User-message text is rendered plain (whitespace-pre-wrap) — not as
 * markdown — to avoid surprising users whose `*emphasis*` or `_under_`
 * gets re-rendered. Only assistant text goes through markdown.
 */

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import ReactMarkdown, { defaultUrlTransform, type Options as MarkdownOptions } from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";

import { MermaidRenderer } from "./SmartViewer/MermaidRenderer";
import { FileChip } from "./FileChip";
import { useFileOpen, useFileTarget } from "./FileOpenContext";
import { parseFileRef } from "../../lib/viewerTarget";
import { AgentChip, useAgentLinks } from "./AgentLinkContext";
import { AGENT_HREF_PREFIX, remarkAgentLinks } from "../../lib/remarkAgentLinks";
import { CodeCopyButton } from "./CodeCopyButton";

const MAX_CODE_LINES = 200;
const MAX_LINE_LENGTH = 2000;

// 2026-04-23 — iterate-20260423-mermaid-render-loop-fix.
//
// Module-level stable references for ReactMarkdown plugins. These never
// change, but creating them inline in the component body produced a new
// array identity each render, which forced ReactMarkdown to re-parse and
// re-mount the subtree on every parent re-render. TaskDetailPage polls
// transcript at 1 Hz, so MermaidRenderer was unmounted + remounted at
// 1 Hz — hence the permanent flicker users observed. Hoisting the
// plugins to module scope is the cheapest way to freeze their identity.
const REMARK_PLUGINS = [remarkGfm];
const REHYPE_PLUGINS = [[rehypeHighlight, { detect: true, ignoreMissing: true }]] as const;

interface Props {
  text: string;
  /** Wrap GFM tables in `.mc-table-wrap` (Mission chat only). */
  tableWrap?: boolean;
}

// 2026-04-23 — iterate-20260423-mermaid-render-loop-fix.
//
// `components` hoisted to module scope and `capLineLengths` memoized below.
// Keeping `components` inside the component (even via useMemo with [])
// still created one new reference per mount; module scope is simpler and
// equivalent because the callbacks close over no component state. The
// only value that varies with props is the capped text, which useMemo
// handles inline.
const REACT_MARKDOWN_COMPONENTS = {
  code(props: { className?: string; children?: ReactNode; node?: unknown }) {
    const { className, children, node: _node, ...rest } = props;
    // Inline code: react-markdown@10 drops the legacy `inline` prop.
    // We detect block-level fences by the language-* className that
    // rehype-highlight relies on and the absence of a parent <pre>
    // collapse marker.
    const isFenced = typeof className === "string" && /\blanguage-/.test(className);
    if (!isFenced) {
      return <InlineCode {...rest}>{children}</InlineCode>;
    }
    const text = childrenToString(children);
    // 2026-04-23 — iterate-20260423-mermaid-in-markdown (FR-03.02).
    // `rehype-highlight` stamps `language-<name>` on the <code>
    // element for every fenced block. `language-mermaid` short-circuits
    // the syntax-highlighted fence and renders the diagram via the
    // lazy MermaidRenderer (same chunk the .mmd/.mermaid SmartViewer
    // path already uses — users who never open a mermaid document
    // still don't pay the ~609 KB mermaid cost).
    if (/\blanguage-mermaid\b/.test(className!)) {
      return <MermaidRenderer text={text} />;
    }
    return (
      <FencedCodeBlock className={className} {...rest}>
        {text}
      </FencedCodeBlock>
    );
  },
  // Long single-line content (think 5 KB log dumps) — wrap + horizontal
  // scroll instead of breaking the layout.
  p(props: { children?: ReactNode }) {
    return <p className="my-1.5 break-words">{props.children}</p>;
  },
  a(props: { children?: ReactNode; href?: string; node?: unknown }) {
    const { node: _node, ...rest } = props;
    return <MarkdownLink {...rest} />;
  },
};

// react-markdown blanks hrefs with unknown schemes (`C:/x.md`, `file:///x.md`); keep the ones
// that are file references so MarkdownLink can chip them (everything else: default policy).
function keepFileRefUrl(url: string, key: string): string {
  // hrefs only: an image `src` of file:///... stays blanked (the browser must never be pointed at the disk)
  return key === "href" && /^(file:\/\/\/|[A-Za-z]:[\\/])/i.test(url) && parseFileRef(url, { decode: true }) ? url : defaultUrlTransform(url);
}

// Inside a FileOpenContext (Mission tab) an inline-code path or a link to a file
// becomes a clickable `.mc-file` chip; elsewhere both render exactly as before.
// A chip is a <button>: never nest it inside a real link (invalid + a11y).
const InsideLinkContext = createContext(false);

function InlineCode({ children, ...rest }: { children?: ReactNode }) {
  const text = childrenToString(children);
  const insideLink = useContext(InsideLinkContext);
  // An unlabelled fenced block also lands here; unlike inline code it ends in a newline.
  const target = useFileTarget(text.includes("\n") || insideLink ? "" : text);
  if (target) return <FileChip target={target} />;
  return (
    <code className="rounded bg-inset px-1 py-0.5 font-mono text-[length:max(12px,0.85em)]" {...rest}>
      {children}
    </code>
  );
}

function MarkdownLink(props: { children?: ReactNode; href?: string }) {
  const target = useFileTarget(props.href ?? "", true); // hooks stay unconditional: the branch below only picks the output
  if (props.href?.startsWith(AGENT_HREF_PREFIX)) return <AgentChip agentId={props.href.slice(AGENT_HREF_PREFIX.length)} label={childrenToString(props.children)} />;
  if (target) {
    const label = childrenToString(props.children);
    return <FileChip target={target} label={label || undefined} />;
  }
  return (
    <InsideLinkContext.Provider value={true}>
      <a
        {...props}
        target="_blank"
        rel="noopener noreferrer"
        className="text-info underline decoration-[var(--info-line)] hover:decoration-[var(--info)]"
      />
    </InsideLinkContext.Provider>
  );
}

// Opt-in (chat feed only): GFM tables sit in a scroll wrapper the chat can
// frame/skin (`.mc-table-wrap`, mission-chat.css). Other consumers keep the
// bare <table> DOM.
const COMPONENTS_WITH_TABLE_WRAP = {
  ...REACT_MARKDOWN_COMPONENTS,
  table(props: { children?: ReactNode; node?: unknown }) {
    const { node: _node, ...rest } = props;
    return (
      <div className="mc-table-wrap">
        <table {...rest} />
      </div>
    );
  },
};

/**
 * FR-01.86 E-15: ONE switch only the chat provides. On: a copy button at the block level of every fence
 * (labelled or not, never Mermaid) and images rendered as links (nothing is fetched). Off (default): untouched.
 */
export const ChatMarkdownContext = createContext(false);

interface HastNode { type?: string; value?: string; tagName?: string; properties?: { className?: unknown }; children?: HastNode[] }
const hastText = (n: HastNode | undefined): string => (n ? (n.type === "text" ? n.value ?? "" : (n.children ?? []).map(hastText).join("")) : "");

const COMPONENTS_FOR_CHAT = {
  ...COMPONENTS_WITH_TABLE_WRAP,
  pre(props: { children?: ReactNode; node?: HastNode }) {
    const code = props.node?.children?.[0];
    const raw = code?.properties?.className;
    const classes = Array.isArray(raw) ? raw.map(String) : [];
    if (classes.includes("language-mermaid")) return <pre>{props.children}</pre>;
    return (
      <div className="chat-codeblock">
        <CodeCopyButton text={hastText(code).replace(/\n$/, "")} />
        <pre>{props.children}</pre>
      </div>
    );
  },
  img(props: { src?: string | Blob; alt?: string; node?: unknown }) {
    const href = typeof props.src === "string" ? props.src : "";
    return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-info underline">{props.alt || "image"}</a> : <span>{props.alt || "image"}</span>;
  },
};

export function MarkdownText({ text, tableWrap = false }: Props) {
  const inChat = useContext(ChatMarkdownContext);
  // Memoize the capped text so identical input produces the same string
  // reference across re-renders. capLineLengths builds a new string only
  // when lines exceed MAX_LINE_LENGTH, but the short-circuit path already
  // returns the original reference — useMemo makes the behaviour explicit
  // and guarantees stability for the long-line branch too.
  const capped = useMemo(() => capLineLengths(text), [text]);
  const ctx = useFileOpen();
  const chips = ctx !== null && ctx.ready !== false; // keep file-looking hrefs only where they can become chips
  const agentLinks = useAgentLinks();
  const agentIds = agentLinks?.ids;
  const remarkPlugins = useMemo<NonNullable<MarkdownOptions["remarkPlugins"]>>(
    () => (agentIds && agentIds.length > 0 ? [...REMARK_PLUGINS, [remarkAgentLinks, { ids: agentIds }]] : REMARK_PLUGINS),
    [agentIds],
  );
  const urlTransform = useMemo(() => {
    const hasAgents = agentIds !== undefined && agentIds.length > 0;
    if (!hasAgents) return chips ? keepFileRefUrl : undefined;
    return (url: string, key: string) =>
      key === "href" && url.startsWith(AGENT_HREF_PREFIX) ? url : chips ? keepFileRefUrl(url, key) : defaultUrlTransform(url);
  }, [chips, agentIds]);

  return (
    <div className="markdown-body text-sm leading-relaxed" data-testid="markdown-body">
      <ReactMarkdown
        urlTransform={urlTransform}
        remarkPlugins={remarkPlugins}
        // rehype-plugins' type in react-markdown v10 is mildly loose;
        // the tuple form is accepted at runtime. Cast to satisfy the
        // type-check without widening the module-level const.
        rehypePlugins={REHYPE_PLUGINS as never}
        components={inChat ? COMPONENTS_FOR_CHAT : tableWrap ? COMPONENTS_WITH_TABLE_WRAP : REACT_MARKDOWN_COMPONENTS}
      >
        {capped}
      </ReactMarkdown>
    </div>
  );
}

function FencedCodeBlock({
  className,
  children,
}: {
  className?: string;
  children: string;
}) {
  // ReactMarkdown's renderer always appends a trailing newline to fenced
  // code; ignore that for counting purposes so a 200-line fence reads as
  // 200, not 201.
  const stripped = children.endsWith("\n") ? children.slice(0, -1) : children;
  const lines = stripped.split("\n");
  const truncated = lines.length > MAX_CODE_LINES;
  const [expanded, setExpanded] = useState(false);
  const visible = truncated && !expanded ? lines.slice(0, MAX_CODE_LINES).join("\n") : stripped;
  return (
    <div
      className="my-2 overflow-hidden"
      style={{ border: "1px solid var(--color-border)", borderRadius: "var(--radius-button)" }}
    >
      <pre className="overflow-x-auto bg-dark p-3 text-xs leading-snug text-inset">
        <code className={className} data-testid="fenced-code">
          {visible}
        </code>
      </pre>
      {truncated && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="block w-full bg-inset px-3 py-1 text-left text-xs text-[var(--color-text)] hover:bg-[var(--color-border)]"
          data-testid="show-more-code"
        >
          {expanded
            ? `Show less (${lines.length} lines)`
            : `Show more (${lines.length - MAX_CODE_LINES} more lines)`}
        </button>
      )}
    </div>
  );
}

function childrenToString(children: ReactNode): string {
  if (typeof children === "string") return children;
  if (Array.isArray(children)) return children.map(childrenToString).join("");
  if (children == null || typeof children === "boolean") return "";
  if (typeof children === "object" && "props" in children) {
    return childrenToString((children as { props: { children?: ReactNode } }).props.children);
  }
  return String(children);
}

/**
 * Soft-wrap any line longer than MAX_LINE_LENGTH at MAX_LINE_LENGTH-char
 * boundaries with zero-width spaces so the renderer can break inside.
 * Without this, a 5 KB single-line log dump pushes the whole transcript
 * column wider than the viewport.
 */
function capLineLengths(text: string): string {
  if (!text.includes("\n") && text.length <= MAX_LINE_LENGTH) return text;
  return text
    .split("\n")
    .map((line) => {
      if (line.length <= MAX_LINE_LENGTH) return line;
      const chunks: string[] = [];
      for (let i = 0; i < line.length; i += MAX_LINE_LENGTH) {
        chunks.push(line.slice(i, i + MAX_LINE_LENGTH));
      }
      return chunks.join("\u200B");
    })
    .join("\n");
}
