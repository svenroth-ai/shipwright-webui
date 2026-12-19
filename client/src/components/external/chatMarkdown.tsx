/*
 * chatMarkdown — the pieces only the chat's Markdown uses (FR-01.86, AC-11, E-15). MarkdownText
 * switches them on through `ChatMarkdownContext`; with it off (the default) none of this renders.
 * A fence becomes ONE dark block: a slim header row (the label the author wrote, the copy button)
 * above the code. Images become links, so nothing is fetched.
 */
import { createContext, useContext, type ReactNode } from "react";

import { CodeCopyButton } from "./CodeCopyButton";

export const ChatMarkdownContext = createContext(false);
/** The Markdown source being rendered: the label after the fence is read from it (an auto-detected language is not a label). */
export const ChatSourceContext = createContext("");

/** The word after the opening fence at `offset` ("" when the fence is bare). Plain string work, no pattern. */
export function fenceLabel(source: string, offset: number | undefined): string {
  if (offset === undefined) return "";
  const end = source.indexOf("\n", offset);
  let line = source.slice(offset, end < 0 ? undefined : end).trimStart();
  while (line.startsWith(">")) line = line.slice(1).trimStart();
  while (line.startsWith("`") || line.startsWith("~")) line = line.slice(1);
  return (line.trim().split(" ")[0] ?? "").split("{")[0] ?? "";
}

interface HastNode { position?: { start?: { offset?: number } }; type?: string; value?: string; properties?: { className?: unknown }; children?: HastNode[] }
const hastText = (n: HastNode | undefined): string => (n ? (n.type === "text" ? n.value ?? "" : (n.children ?? []).map(hastText).join("")) : "");

export function ChatPre(props: { children?: ReactNode; node?: HastNode }) {
  const source = useContext(ChatSourceContext);
  const code = props.node?.children?.[0];
  const raw = code?.properties?.className;
  const classes = Array.isArray(raw) ? raw.map(String) : [];
  if (classes.includes("language-mermaid")) return <pre>{props.children}</pre>;
  const lang = fenceLabel(source, props.node?.position?.start?.offset);
  return (
    <div className="chat-codeblock" data-testid="chat-codeblock">
      <div className="chat-code-head">
        <span className="chat-code-lang" data-testid="chat-code-lang">{lang}</span>
        <CodeCopyButton text={hastText(code).replace(/\n$/, "")} />
      </div>
      <pre>{props.children}</pre>
    </div>
  );
}

export function ChatImage(props: { src?: string | Blob; alt?: string; node?: unknown }) {
  const href = typeof props.src === "string" ? props.src : "";
  return href ? <a href={href} target="_blank" rel="noopener noreferrer" className="text-info underline">{props.alt || "image"}</a> : <span>{props.alt || "image"}</span>;
}
