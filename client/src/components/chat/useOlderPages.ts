/*
 * useOlderPages — the older sections of the conversation the page has asked for (FR-01.86).
 *
 * They belong to one chain: task, file token and the offset where the snapshot's items begin. A snapshot with
 * the same pair keeps them, another pair discards them, and an answer for a chain that is no longer current is
 * ignored. One request at a time, asked for by the button or by the offer coming into view (useOlderAutoLoad).
 */
import { useCallback, useRef, useState, type MutableRefObject } from "react";

import type { ChatItem, ChatOlderPage } from "../../types/chatWire";

/** nothing: the last section held no message; changed: the file is another one, the offer is withdrawn. */
export type OlderStatus = "idle" | "loading" | "failed" | "nothing" | "changed";

export interface OlderPages {
  /** Oldest section first. */
  pages: ChatItem[][];
  status: OlderStatus;
  /** Where the next older section ends; null: the beginning is shown (or there is nothing older). */
  before: number | null;
  load: () => void;
  /** The feed sets this: it is called right before a section is put into the page, to note the reading position. */
  beforeCommit: MutableRefObject<() => void>;
}

interface Held { chain: string; pages: ChatItem[][]; status: OlderStatus; before: number | null }

/** Longer than the server's own limit: only a connection that hangs runs into it. */
const TIMEOUT_MS = 15_000;

const isPage = (v: unknown): v is ChatOlderPage => {
  const p = v as Partial<ChatOlderPage> | null;
  return !!p && Array.isArray(p.items) && (p.before === null || typeof p.before === "number");
};

export function useOlderPages(taskId: string, olderBefore: number | null, olderToken: string | null, prefix = "/api/chat"): OlderPages {
  const chain = olderBefore !== null && olderToken !== null ? `${taskId}|${olderToken}|${olderBefore}` : "";
  const fresh: Held = { chain, pages: [], status: "idle", before: chain === "" ? null : olderBefore };
  const [stored, setStored] = useState<Held>(fresh);
  if (stored.chain !== chain) setStored(fresh);
  const held = stored.chain === chain ? stored : fresh;

  const now = useRef({ held, olderToken, busy: "" });
  now.current.held = held;
  now.current.olderToken = olderToken;
  const beforeCommit = useRef<() => void>(() => undefined);

  const load = useCallback((): void => {
    const { held: asked, olderToken: token, busy } = now.current;
    if (asked.before === null || busy === asked.chain) return;
    now.current.busy = asked.chain;
    // An answer belongs to one chain AND one cursor: the same conversation can come back with another cursor.
    const same = (h: Held): boolean => h.chain === asked.chain && h.before === asked.before;
    const change = (next: Partial<Held>): void => setStored((s) => (same(s) ? { ...s, ...next } : s));
    change({ status: "loading" });
    void (async () => {
      let answer: ChatOlderPage | "changed" | null = null;
      try {
        const res = await fetch(`${prefix}/${encodeURIComponent(taskId)}/older`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ before: asked.before, token }),
          ...(typeof AbortSignal.timeout === "function" ? { signal: AbortSignal.timeout(TIMEOUT_MS) } : {}),
        });
        const body: unknown = await res.json().catch(() => null);
        if (res.ok && isPage(body)) answer = body;
        else if (res.status === 409 && (body as { error?: unknown } | null)?.error === "history_changed") answer = "changed";
      } catch {
        /* no answer: failed, the user may try again */
      }
      if (now.current.busy === asked.chain) now.current.busy = "";
      if (!same(now.current.held)) return; // the conversation shown now is another one, or stands elsewhere in it
      if (answer === null) return change({ status: "failed" });
      beforeCommit.current();
      if (answer === "changed") return change({ pages: [], before: null, status: "changed" });
      const { before } = answer;
      const items = prefix !== "/api/org/skill-creator/chat" ? answer.items : answer.items.map(item =>
        item.kind === "user" && item.text.startsWith("/leadwright-skill-creator ") ?
          { ...item, text: item.text.slice("/leadwright-skill-creator ".length) } : item);

      setStored((s) => (same(s) ? { ...s, pages: items.length > 0 ? [items, ...s.pages] : s.pages, before, status: items.length === 0 ? "nothing" : "idle" } : s));
    })();
  }, [taskId, prefix]);

  return { pages: held.pages, status: held.status, before: held.before, load, beforeCommit };
}
