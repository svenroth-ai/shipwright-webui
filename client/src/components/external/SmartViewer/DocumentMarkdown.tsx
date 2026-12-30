/*
 * DocumentMarkdown — SmartViewer's markdown renderer for PROJECT FILES
 * (iterate-2026-05-30-smartviewer-render-ux, FR-01.02).
 *
 * The transcript's `MarkdownText` MUST keep the no-raw-HTML XSS contract
 * (DO-NOT guards #4/#5 — it renders Claude output). File preview content is
 * the user's OWN project docs, so this separate renderer enables a CONTROLLED
 * subset of HTML:
 *   - `rehype-raw` parses inline/block HTML so `<a id="trg-…">` anchors + the
 *     RTM cross-links resolve (AC7) and `<!-- … -->` comments become comment
 *     nodes that the sanitizer drops (AC4) …
 *   - … ALWAYS paired with `rehype-sanitize` (custom schema below) — no
 *     `<script>` / `on*` / `style` / `javascript:` survives, and the default
 *     `user-content-` clobber prefix is RETAINED (DOM-clobbering defense).
 *   - `rehype-slug` stamps heading IDs so `[…](#heading)` links resolve (AC8).
 *   - leading YAML frontmatter (`---…---`) is preprocessed into a fenced
 *     ```yaml block so it renders as a recognisable metadata block (AC6).
 *
 * Anchor nav (AC8) — two cases, both scoped to THIS pane (never the window):
 *   - same-document `#fragment` → scroll the matching id into view here.
 *   - relative cross-file link, any extension (e.g. the RTM → spec.md) →
 *     delegated to `onDocLinkClick`, which the SmartViewer follows in-pane
 *     and re-lands via `scrollToFragment`.
 * Fragment resolution checks both the raw id AND its `user-content-`-prefixed
 * form (raw-HTML anchor ids are prefixed by the sanitizer; rehype-slug heading
 * ids are added after sanitize and stay unprefixed).
 */

import { useCallback, useEffect, useMemo, useRef, type ReactNode, type MouseEvent } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize, { defaultSchema } from "rehype-sanitize";
import rehypeSlug from "rehype-slug";
import rehypeHighlight from "rehype-highlight";

import { ChatImage, ChatMermaid } from "../chatMarkdown";
import { useInertContent } from "../inertContent";
import { MarkdownBoundary, rehypeDepthLimit } from "../MarkdownBoundary";
import { useAutoFitTableColumns } from "./useAutoFitTableColumns";
import { safeDecode } from "./useDocNavigation";

const SANITIZE_SCHEMA = {
  ...defaultSchema,
  attributes: {
    ...defaultSchema.attributes,
    "*": [...(defaultSchema.attributes?.["*"] ?? []), "id", "className"],
  },
};

const CLOBBER_PREFIX = "user-content-";

const REMARK_PLUGINS = [remarkGfm];
const REHYPE_PLUGINS = [
  rehypeRaw,
  [rehypeSanitize, SANITIZE_SCHEMA],
  rehypeSlug,
  [rehypeHighlight, { detect: true, ignoreMissing: true }],
] as const;
// A 2.0 document: the depth limit too, after the sanitiser and before anything that walks the tree by recursion.
const INERT_REHYPE_PLUGINS = [...REHYPE_PLUGINS.slice(0, 2), rehypeDepthLimit, ...REHYPE_PLUGINS.slice(2)];

interface Props {
  text: string;
  /** A scoped snapshot cannot load linked images from the host or the web. */
  isolatedSnapshot?: boolean;
  /** Follow a relative `*.md(#frag)` cross-file link in-pane (AC8). */
  onDocLinkClick?: (href: string) => void;
  /** Scroll to this fragment once, after a cross-file navigation lands. */
  scrollToFragment?: string | null;
  /**
   * Turn a RELATIVE image `src` (`diagram.svg`, `../img/a.png`) into a loadable URL (the file
   * route of the document's own project). Without it a relative `src` resolves against the
   * app's URL and shows a broken placeholder. Absolute / data URLs are never passed in.
   */
  resolveImageSrc?: (src: string) => string | null;
}

/**
 * Convert a leading YAML frontmatter block (`---\n…\n---`) into a fenced
 * ```yaml code block so it renders as a recognisable metadata block instead
 * of a `<hr>` + raw body text. Only fires on a fully-closed leading fence at
 * position 0; otherwise returns the text unchanged. Exported for unit tests.
 */
export function frontmatterToCodeFence(text: string): string {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  // Reject a leading thematic break masquerading as frontmatter: real
  // frontmatter has a non-empty body whose first line is `key: value`, not a
  // blank line (which is what `---`-HR-then-prose-then-`---` would capture).
  if (!m || !m[1].trim() || /^[ \t]*\r?\n/.test(m[1])) return text;
  return "```yaml\n" + m[1] + "\n```\n" + text.slice(m[0].length);
}

/**
 * A relative link to another file of the same tree (`../sub/x.md`, `data.json`,
 * `/docs/a.md`), not `#frag` / `scheme:` / `//host`. Every such link is followed
 * IN the viewer (like VS Code) — letting the browser resolve it would open
 * `localhost:<port>/…` in a new tab. The viewer shows what it can (markdown,
 * code, text, image) and a "no preview" state for the rest.
 */
export function isInternalDocLink(href: string): boolean {
  if (!href || href.startsWith("#")) return false;
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("//")) return false;
  return true;
}


/**
 * Resolve a `#fragment` link to its target element within `container`,
 * accounting for the sanitizer's `user-content-` clobber prefix on raw-HTML
 * ids (rehype-slug heading ids stay unprefixed). Exact id comparison — robust
 * to any id characters. Exported for unit tests.
 */
export function findAnchorTarget(
  container: HTMLElement,
  fragId: string,
): HTMLElement | null {
  const wanted = new Set([fragId, CLOBBER_PREFIX + fragId]);
  for (const el of container.querySelectorAll<HTMLElement>("[id]")) {
    if (wanted.has(el.id)) return el;
  }
  return null;
}

/** Nearest scrollable ancestor — the SmartViewer pane, NOT the window. */
function nearestScrollParent(el: HTMLElement | null): HTMLElement | null {
  let n = el?.parentElement ?? null;
  while (n) {
    const oy = getComputedStyle(n).overflowY;
    if (oy === "auto" || oy === "scroll") return n;
    n = n.parentElement;
  }
  return null;
}

function scrollTargetIntoPane(container: HTMLElement, target: HTMLElement): void {
  const scroller = nearestScrollParent(container);
  if (scroller) {
    const tr = target.getBoundingClientRect();
    const sr = scroller.getBoundingClientRect();
    scroller.scrollTop += tr.top - sr.top - 12; // 12px ≈ scroll-margin-top
    scroller.scrollLeft += tr.left - sr.left;
  } else {
    target.scrollIntoView({ behavior: "smooth", block: "start" });
  }
}

function childrenToString(children: ReactNode): string {
  if (typeof children === "string") return children;
  if (Array.isArray(children)) return children.map(childrenToString).join("");
  if (children == null || typeof children === "boolean") return "";
  if (typeof children === "object" && "props" in children) {
    return childrenToString(
      (children as { props: { children?: ReactNode } }).props.children,
    );
  }
  return String(children);
}

const COMPONENTS = {
  // Preserve mermaid-in-markdown diagrams for file preview (the old
  // MarkdownText path supported them); everything else falls through to the
  // default <code>/<pre> + rehype-highlight.
  code(props: { className?: string; children?: ReactNode; node?: unknown }) {
    const { className, children, node: _node, ...rest } = props;
    if (typeof className === "string" && /\blanguage-mermaid\b/.test(className)) {
      return <ChatMermaid className={className} text={childrenToString(children)} />;
    }
    return (
      <code className={className} {...rest}>
        {children}
      </code>
    );
  },
  // Column headers get `scope="col"` so a screen reader announces which
  // column a cell belongs to when reading down the table (WCAG 1.3.1) —
  // react-markdown's default <th> carries no scope at all.
  th(props: { children?: ReactNode; node?: unknown }) {
    const { node: _node, ...rest } = props;
    return <th scope="col" {...rest} />;
  },
  a(props: { href?: string; children?: ReactNode; id?: string }) {
    const { href, ...rest } = props;
    // Bare anchor target (`<a id="trg-…"></a>`) — invisible jump target.
    if (!href) return <a {...rest} />;
    // Same-document fragment OR relative cross-file doc link — keep a real
    // href (keyboard-focusable); the container's delegated onClick navigates.
    if (href.startsWith("#") || isInternalDocLink(href)) {
      return <a href={href} {...rest} />;
    }
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-info underline decoration-[var(--info-line)] hover:decoration-[var(--info)]"
        {...rest}
      />
    );
  },
};

export function DocumentMarkdown({ text, onDocLinkClick, scrollToFragment, resolveImageSrc, isolatedSnapshot }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const inert = useInertContent();
  const components = useMemo(
    () => ({
      ...COMPONENTS,
      img(props: { src?: string; alt?: string; node?: unknown }) {
        const { src, alt, node: _node, ...rest } = props;
        if(isolatedSnapshot) return <span>{alt || "Image omitted from this preview"}</span>;
        // The unresolved address: the viewer follows a relative link itself.
        if (inert) return <ChatImage src={src} alt={alt || src} />;
        const resolved = src && resolveImageSrc && isInternalDocLink(src) ? resolveImageSrc(src) : null;
        return <img src={resolved ?? src} alt={alt ?? ""} loading="lazy" {...rest} />;
      },
      // A <picture> source loads by itself; its <img> above is the link.
      ...(inert && { source: () => null }),
    }),
    [resolveImageSrc,isolatedSnapshot,inert],
  );
  const processed = useMemo(() => frontmatterToCodeFence(text), [text]);

  const onClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      const anchor = (e.target as HTMLElement).closest?.("a[href]");
      if (!anchor) return;
      const href = anchor.getAttribute("href") ?? "";
      const container = ref.current;
      if (!container) return;
      if (href.startsWith("#")) {
        if (href === "#") return;
        const target = findAnchorTarget(container, safeDecode(href.slice(1)));
        if (!target) return; // unknown fragment — let the browser handle it
        e.preventDefault();
        scrollTargetIntoPane(container, target);
        return;
      }
      if (isInternalDocLink(href)) {
        // Hosts without a handler (Mission, Compliance) may carry root-relative APP routes
        // (`/projects/…`): leave those to the browser. Everything else is swallowed — a relative
        // href resolved by the browser would leave the app for `localhost:<port>/…`.
        if (!isolatedSnapshot && !onDocLinkClick && href.startsWith("/")) return;
        e.preventDefault();
        if (e.button === 0) onDocLinkClick?.(href); // a middle-click is swallowed, not followed
      }
    },
    [onDocLinkClick,isolatedSnapshot],
  );

  // After a cross-file navigation lands (new text + fragment), scroll to it.
  useEffect(() => {
    if (!scrollToFragment) return;
    const container = ref.current;
    if (!container) return;
    const target = findAnchorTarget(container, scrollToFragment);
    if (target) scrollTargetIntoPane(container, target);
  }, [scrollToFragment, processed]);

  useAutoFitTableColumns(ref, [processed]);

  return (
    <div
      ref={ref}
      className="markdown-body text-sm leading-relaxed"
      data-testid="document-markdown"
      onClick={onClick}
      onAuxClick={onClick}
    >
      <MarkdownBoundary text={text}>
        <ReactMarkdown
          remarkPlugins={REMARK_PLUGINS}
          rehypePlugins={(inert ? INERT_REHYPE_PLUGINS : REHYPE_PLUGINS) as never}
          components={components}
        >
          {processed}
        </ReactMarkdown>
      </MarkdownBoundary>
    </div>
  );
}
