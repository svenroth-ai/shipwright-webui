/*
 * MarkdownEditorDialog — the editor in a centered Radix dialog, for whatever an
 * `EditorSource` loads and saves (FR-01.34, FR-01.81). Mirrors
 * SmartViewerModal's dialog chrome. Lifecycle:
 *   loading → editing ⇄ diff → (save) → onSaved + close
 *   loading → load_error (file vanished/unreadable — review #4)
 *   diff/save → conflict (the file changed — edits PRESERVED, review #11)
 *
 * The file is loaded FRESH on open so the save's precondition is taken with the
 * bytes the user edits. `rich`: TipTap; the diff and warn banner are the safety
 * nets for the lossy Markdown↔ProseMirror round-trip. `raw`: a plain text area;
 * `rawTextFidelity` keeps every byte the user did not change, a conflict keeps
 * the draft, and unsaved changes survive Escape and a click outside; a copy in
 * session storage (`keptDraft`) survives the page going away under the dialog.
 */

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { useEditor, EditorContent } from "@tiptap/react";

import {
  buildEditorExtensions,
  serializeEditorMarkdown,
  detectLossyConstructs,
  splitMarkdownEnvelope,
  type MarkdownEnvelope,
} from "../../../lib/markdownTiptap";
import { markdownSaveText } from "../../../lib/markdownSaveText";
import { MarkdownConflictError } from "../../../lib/markdownFileApi";
import { ApiError } from "../../../lib/externalApi";
import { fromSurfaceText, toSurfaceText } from "../../../lib/rawTextFidelity";
import { MermaidCodeBlockView } from "./MermaidCodeBlockView";
import { MarkdownDiffView } from "./MarkdownDiffView";
import { MarkdownEditorTools } from "./MarkdownEditorTools";
import { MarkdownEditorHeader } from "./MarkdownEditorHeader";
import { MarkdownEditorBanners } from "./MarkdownEditorBanners";
import { MarkdownEditorFooter } from "./MarkdownEditorFooter";
import { RawMarkdownField } from "./RawMarkdownField";
import { DraftStashBar } from "./DraftStashBar";
import type { EditorSource } from "./editorSource";
import { EditorLoadState } from "./EditorLoadState";
import { keepDraftCopy, readDraft } from "./keptDraft";
import { useEditorClosing } from "./useEditorClosing";

interface Props<R> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Memoise it: a new object reloads the file. */
  source: EditorSource<R>;
  onSaved: (result: R) => void;
  /** Shown beside the editor (below it on a narrow screen). */
  aside?: ReactNode;
  leadwright?: boolean;
}

type Phase = "loading" | "load_error" | "editing" | "diff" | "saving" | "conflict";

export function MarkdownEditorDialog<R>({ open, onOpenChange, source, onSaved, aside, leadwright }: Props<R>) {
  const raw = source.mode === "raw";
  const [phase, setPhase] = useState<Phase>("loading");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [hasFrontmatter, setHasFrontmatter] = useState(false);
  const original = useRef<string>("");
  const version = useRef<string>("");
  // The non-prose envelope the editor must NOT touch (markdownTiptap.ts).
  const envelopeRef = useRef<MarkdownEnvelope | null>(null);
  // The editor's own serialization right after load — lets toDiff tell a block the
  // user edited from one the editor merely re-formatted (markdownSaveText.ts).
  const baselineRef = useRef<string>("");
  // Monotonic load token — discards a stale/superseded async load result
  // (modal reopened for another path, closed mid-flight, or reload-on-conflict).
  const loadGen = useRef(0);
  const [edited, setEdited] = useState<string>("");
  // Raw mode: the text area's value, the draft set aside by a conflict reload,
  // and what the conflict said the file holds now.
  const [surface, setSurface] = useState("");
  const [stash, setStash] = useState<string | null>(null);
  const conflict = useRef<{ text: string; version: string } | null>(null);

  // Raw mode keeps this (unused) instance: hooks cannot be conditional.
  const editor = useEditor({
    extensions: buildEditorExtensions({ codeBlockView: MermaidCodeBlockView }),
    content: "",
    immediatelyRender: true,
    editorProps: {
      attributes: {
        class: "markdown-body md-editor-surface focus:outline-none min-h-full",
        "data-testid": "md-editor-surface",
      },
    },
  });

  const describe = useCallback(
    (err: unknown) =>
      source.describeError?.(err) ?? (err instanceof ApiError ? err.code : err instanceof Error ? err.message : String(err)),
    [source],
  );

  const show = useCallback(
    (text: string, nextVersion: string) => {
      original.current = text;
      version.current = nextVersion;
      setEdited(text); // baseline so a no-op save is detectable
      if (source.mode === "raw") {
        setSurface(toSurfaceText(text));
      } else {
        const env = splitMarkdownEnvelope(text);
        envelopeRef.current = env;
        setHasFrontmatter(env.frontmatter.length > 0);
        // env.core (frontmatter stripped), NOT the whole file — the editor only
        // ever sees env.core, so the warn banner must classify the SAME text
        // (doubt-reviewer LOW finding, iterate-2026-08-31).
        setWarnings(detectLossyConstructs(env.core));
        // The editor owns ONLY the prose body; frontmatter / line-endings /
        // trailing newline live in the envelope and are re-attached on serialize.
        editor?.commands.setContent(env.core);
        baselineRef.current = editor ? serializeEditorMarkdown(editor) : "";
      }
      setPhase("editing");
    },
    [source, editor],
  );

  const load = useCallback(async () => {
    const gen = ++loadGen.current;
    setPhase("loading");
    setErrorMsg(null);
    try {
      const res = await source.load();
      if (gen !== loadGen.current) return; // superseded (reopen / close / reload)
      const kept = readDraft(source.draftKey);
      show(res.text, res.version);
      if (kept !== null && kept !== toSurfaceText(res.text)) setStash((s) => s ?? kept);
    } catch (err) {
      if (gen !== loadGen.current) return;
      setErrorMsg(describe(err));
      setPhase("load_error");
    }
  }, [source, show, describe]);

  // Load fresh content each time the dialog opens. Bumping loadGen on cleanup
  // invalidates any in-flight load if it closes before it resolves (review #3/#5).
  useEffect(() => {
    if (open && editor) {
      setStash(null);
      void load();
    }
    return () => {
      loadGen.current++;
    };
  }, [open, editor, load]);

  const toDiff = useCallback(() => {
    if (raw) {
      setEdited(fromSurfaceText(original.current, surface));
      setPhase("diff");
      return;
    }
    if (!editor) return;
    const env = envelopeRef.current;
    // The whole file, so the diff (and the save) compares file vs file. Blocks the
    // user did not touch go back byte-for-byte.
    const current = serializeEditorMarkdown(editor);
    setEdited(env ? markdownSaveText(original.current, env, baselineRef.current, current) : current);
    setPhase("diff");
  }, [raw, surface, editor]);

  const doSave = useCallback(async () => {
    setPhase("saving");
    setErrorMsg(null);
    try {
      const result = await source.save(edited, version.current);
      keepDraftCopy(source.draftKey, null);
      onSaved(result);
      onOpenChange(false);
    } catch (err) {
      if (err instanceof MarkdownConflictError) {
        conflict.current =
          err.currentText !== null && err.currentFingerprint !== null ? { text: err.currentText, version: err.currentFingerprint } : null;
        setPhase("conflict");
        return;
      }
      setErrorMsg(describe(err));
      setPhase("diff"); // stay on the diff with a save-error banner
    }
  }, [source, edited, onSaved, onOpenChange, describe]);

  const reload = useCallback(() => {
    if (source.mode === "raw") setStash(surface);
    const current = conflict.current;
    if (source.mode === "raw" && current) {
      setErrorMsg(null);
      show(current.text, current.version);
    } else {
      void load();
    }
  }, [source, surface, show, load]);

  const putBack = () => {
    if (stash === null) return;
    setSurface(stash);
    setStash(null);
    setPhase("editing");
  };

  const busy = phase === "saving";
  const opened = phase !== "loading" && phase !== "load_error";
  const dirty = raw && opened && (stash !== null || surface !== toSurfaceText(original.current));
  // Editor + formatting toolbar show in every phase except loading/load_error/diff.
  const showEditor = phase === "editing" || phase === "saving" || phase === "conflict";
  const unsaved = surface !== toSurfaceText(original.current) ? surface : stash;
  const changed = () =>
    raw ? dirty || stash !== null : opened && !!editor && serializeEditorMarkdown(editor) !== baselineRef.current;
  const { keepDraft, requestClose, discardDialog } = useEditorClosing(
    { draftKey: source.draftKey, open, onOpenChange, raw, opened, busy, dirty, unsaved, changed, leadwright },
  );

  return (
    <Dialog.Root open={open} onOpenChange={(o) => !busy && (o ? onOpenChange(o) : requestClose())}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={keepDraft}
          onInteractOutside={keepDraft}
          className="mde-dialog fixed left-1/2 top-1/2 z-50 flex h-[90vh] w-[min(1100px,92vw,var(--safe-w))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-card,12px)] bg-[var(--color-surface,#ffffff)] shadow-[var(--shadow-modal,0_20px_60px_rgba(0,0,0,0.28))]"
          data-leadwright-form={leadwright ? "" : undefined}
          data-testid="markdown-editor-modal"
          data-phase={phase}
        >
          <MarkdownEditorHeader path={source.title} busy={busy} />

          <div className="mde-notices">
            <MarkdownEditorBanners
              phase={phase}
              warnings={warnings}
              hasFrontmatter={hasFrontmatter}
              errorMsg={errorMsg}
              note={source.note}
              conflictNote={source.conflictNote}
              errorPrefix={source.errorPrefix}
            />
            {raw && phase === "conflict" && <DraftStashBar draft={fromSurfaceText(original.current, surface)} />}
            {raw && stash !== null && (phase === "editing" || phase === "diff" || phase === "load_error") && (
              <DraftStashBar draft={fromSurfaceText(original.current, stash)} onPutBack={phase === "load_error" ? undefined : putBack} />
            )}
          </div>

          {!raw && showEditor && <MarkdownEditorTools editor={editor} />}
          <div className="mde-body flex min-h-0 flex-1 flex-col md:flex-row">
            <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4">
              <EditorLoadState phase={phase} errorMsg={errorMsg} />
              {phase === "diff" ? (
                <MarkdownDiffView
                  original={raw ? toSurfaceText(original.current) : original.current}
                  edited={raw ? toSurfaceText(edited) : edited}
                />
              ) : (
                <div className={showEditor ? "h-full" : "hidden"}>
                  {raw ? (
                    <RawMarkdownField previewBodyOnly value={surface} readOnly={phase !== "editing"} label={source.rawLabel ?? source.title} onChange={setSurface} />
                  ) : (
                    <EditorContent editor={editor} className="h-full text-sm leading-relaxed" />
                  )}
                </div>
              )}
            </div>
            {aside}
          </div>

          <div className="mde-foot flex items-center justify-end gap-2 border-t border-[var(--color-border,#e0dbd4)] px-4 py-2.5">
            <MarkdownEditorFooter
              phase={phase}
              busy={busy}
              edited={edited}
              original={original.current}
              onClose={requestClose}
              onReload={reload}
              onBackToEditor={() => setPhase("editing")}
              onReview={toDiff}
              onSave={() => void doSave()}
              reloadLabel={source.reloadLabel}
              savingLabel={source.savingLabel}
            />
          </div>
          {discardDialog}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
