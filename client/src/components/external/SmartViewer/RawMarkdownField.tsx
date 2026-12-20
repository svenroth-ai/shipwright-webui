import { useId, useLayoutEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Bold, Heading2, Heading3, Info, List, ListOrdered } from "lucide-react";

import { splitMarkdownEnvelope } from "../../../lib/markdownEnvelope";
import { RawTextSurface } from "./RawTextSurface";

const actions = [
  { label: "Heading 2", Icon: Heading2, prefix: "## " },
  { label: "Heading 3", Icon: Heading3, prefix: "### " },
  { label: "Bold", Icon: Bold, prefix: "**" },
  { label: "Bulleted list", Icon: List, prefix: "- " },
  { label: "Numbered list", Icon: ListOrdered, prefix: "1. " },
] as const;

type Action = (typeof actions)[number];
type Selection = { start: number; end: number };
type EditorPosition = Selection & { scrollTop: number; scrollLeft: number };

function positionOf(textarea: HTMLTextAreaElement): EditorPosition {
  const { selectionStart: start, selectionEnd: end, scrollTop, scrollLeft } = textarea;
  return { start, end, scrollTop, scrollLeft };
}

function insertFormat(text: string, { start, end }: Selection, action: Action) {
  if (action.label === "Bold") {
    if (text.slice(Math.max(0, start - 2), start) === "**" && text.slice(end, end + 2) === "**") {
      return { value: text.slice(0, start - 2) + text.slice(start, end) + text.slice(end + 2),
        selection: { start: start - 2, end: end - 2 } };
    }
    const value = text.slice(0, start) + "**" + text.slice(start, end) + "**" + text.slice(end);
    return { value, selection: { start: start + 2, end: end + 2 } };
  }
  const first = start === 0 ? 0 : text.lastIndexOf("\n", start - 1) + 1;
  const last = text.indexOf("\n", end > start && text[end - 1] === "\n" ? end - 1 : end);
  const limit = last < 0 ? text.length : last;
  const lines = text.slice(first, limit).split("\n");
  const parts = lines.map((line) => /^([ \t]*)(?:(#{1,6}|[-+*]|\d{1,9}[.)])(?=[ \t]|$)[ \t]*)?(.*)$/s.exec(line)!);
  const matching = (marker: string | undefined) => action.label === "Bulleted list" ? /^[-+*]$/.test(marker ?? "")
    : action.label === "Numbered list" ? /^\d+[.)]$/.test(marker ?? "") : marker === action.prefix.trim();
  const remove = parts.filter((part) => part[0].trim()).every((part) => matching(part[2])) && lines.some((line) => line.trim());
  let number = 0;
  const marked = parts.map(([line, indent, , content]) => {
    if (parts.length > 1 && !line.trim()) return line;
    const prefix = remove ? "" : action.label === "Numbered list" ? `${++number}. ` : action.prefix;
    return indent + prefix + content;
  }).join("\n");
  const caret = Math.max(first, start + marked.length - lines[0].length);
  return {
    value: text.slice(0, first) + marked + text.slice(limit),
    selection: start === end
      ? { start: caret, end: caret }
      : { start: first, end: first + marked.length },
  };
}

const safePreview = {
  a: ({ children }: { children?: React.ReactNode }) => <span>{children}</span>,
  img: ({ alt }: { alt?: string }) => <span>{alt}</span>,
};

interface Props {
  value: string;
  label: string;
  onChange: (value: string) => void;
  readOnly?: boolean;
  rows?: number;
  placeholder?: string;
  hint?: string;
  previewBodyOnly?: boolean;
}

export function RawMarkdownField({ value, label, onChange, readOnly = false, rows, placeholder, hint, previewBodyOnly = false }: Props) {
  const [preview, setPreview] = useState(false);
  const [help, setHelp] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const pending = useRef<EditorPosition | null>(null);
  const id = useId();

  useLayoutEffect(() => {
    const selection = pending.current;
    if (preview || !selection || !textarea.current) return;
    pending.current = null;
    textarea.current.focus();
    textarea.current.setSelectionRange(selection.start, selection.end);
    textarea.current.scrollTop = selection.scrollTop;
    textarea.current.scrollLeft = selection.scrollLeft;
  }, [value, preview]);

  const format = (action: Action) => {
    const el = textarea.current;
    if (!el || readOnly) return;
    const position = positionOf(el);
    const next = insertFormat(value, position, action);
    pending.current = { ...position, ...next.selection };
    onChange(next.value);
  };
  const control = "btn-outline btn-row-level min-h-11 min-w-11";
  const icon = control + " w-11 px-0!";
  const previewText = preview && previewBodyOnly ? splitMarkdownEnvelope(value).core : value;
  return <section aria-label={label + " editor"} className={rows ? "min-w-0 space-y-2" : "flex h-full min-h-0 min-w-0 flex-col gap-2"}>
    <div className="flex flex-wrap items-center gap-2">
      <label className="org-field" htmlFor={id}>{label}</label>
      <button type="button" className={icon + " rounded-full!"} aria-label={"Writing help for " + label}
        aria-expanded={help} aria-controls={id + "-help"} onClick={() => setHelp(!help)}><Info size={16} aria-hidden="true" /></button>
    </div>
    <p className="org-muted text-sm">Plain text is fine. Markdown is optional.</p>
    {hint && <p className="org-muted text-sm">{hint}</p>}
    <p id={id + "-help"} hidden={!help} className="org-muted text-sm">
      Write in plain language. Formatting is optional. For example, type <code>## Priorities</code> for a heading
      or use the bold button on selected words. Preview shows how the text reads.
    </p>
    <div className="flex flex-wrap items-center gap-1">
      {!preview && <div role="group" aria-label={"Format " + label} className="flex flex-wrap gap-1">
        {actions.map((action) => <button key={action.label} type="button" className={icon}
          aria-label={action.label} title={action.label} disabled={readOnly}
          onMouseDown={(event) => event.preventDefault()} onClick={() => format(action)}>
          <action.Icon size={16} aria-hidden="true" />
        </button>)}
      </div>}
      <button type="button" className={control} aria-expanded={preview} aria-controls={id + "-preview"}
        onClick={() => {
          if (!preview && textarea.current) pending.current = positionOf(textarea.current);
          setPreview(!preview);
        }}>{preview ? "Back to writing" : "Preview"}</button>
    </div>
    <div hidden={preview} className={rows ? undefined : "min-h-0 flex-1"}>
      <RawTextSurface id={id} textareaRef={textarea} rows={rows} placeholder={placeholder}
        value={value} readOnly={readOnly} label={label} onChange={onChange} />
    </div>
    <div hidden={!preview} id={id + "-preview"} role="region" aria-label={label + " preview"}
      className={rows ? undefined : "min-h-0 flex-1 overflow-auto"}>
      {preview && (previewText.trim() ? <div className="markdown-body min-w-0 overflow-x-auto [overflow-wrap:anywhere]">
        <ReactMarkdown skipHtml remarkPlugins={[remarkGfm]} components={safePreview}>{previewText}</ReactMarkdown>
      </div> : <p className="org-muted">There is no text to preview yet.</p>)}
    </div>
  </section>;
}
