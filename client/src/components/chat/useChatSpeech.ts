/*
 * useChatSpeech — dictation into the message field with the browser's speech recognition
 * (FR-01.86, AC-8, E-20, E-21). Where the browser has none, or the page is not a secure context,
 * `supported` is false and the screen renders no microphone button. The audio goes to the browser
 * vendor: the first use shows a one-time note (remembered in the browser) before the microphone
 * opens. A "microphone blocked" notice can be dismissed and clears itself.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export const SPEECH_NOTE_KEY = "shipwright:chat-speech-note";
export const BLOCKED_CLEAR_MS = 8000;

interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal?: boolean }> }) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
export type RecognitionCtor = new () => RecognitionLike;

export interface SpeechEnv {
  ctor: RecognitionCtor | undefined;
  secure: boolean;
}

export function browserSpeechEnv(): SpeechEnv {
  const w = typeof window === "undefined" ? undefined : (window as unknown as Record<string, unknown>);
  return {
    ctor: (w?.SpeechRecognition ?? w?.webkitSpeechRecognition) as RecognitionCtor | undefined,
    secure: typeof window !== "undefined" && window.isSecureContext === true,
  };
}

export interface ChatSpeech {
  supported: boolean;
  listening: boolean;
  blocked: boolean;
  /** The one-time privacy note is showing: confirm it to start. */
  noteOpen: boolean;
  toggle(): void;
  confirmNote(): void;
  cancelNote(): void;
  dismissBlocked(): void;
}

export function useChatSpeech(onText: (text: string) => void, env: SpeechEnv = browserSpeechEnv()): ChatSpeech {
  const [listening, setListening] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const recRef = useRef<RecognitionLike | null>(null);
  const textRef = useRef(onText);
  textRef.current = onText;
  const supported = env.secure && env.ctor !== undefined;

  useEffect(() => {
    if (!blocked) return;
    const t = setTimeout(() => setBlocked(false), BLOCKED_CLEAR_MS);
    return () => clearTimeout(t);
  }, [blocked]);
  useEffect(() => () => { try { recRef.current?.stop(); } catch { /* not started */ } }, []);

  const start = useCallback(() => {
    if (!env.ctor) return;
    try {
      const rec = new env.ctor();
      rec.lang = typeof navigator !== "undefined" && navigator.language ? navigator.language : "en-US";
      rec.continuous = false;
      rec.interimResults = false;
      rec.onresult = (e) => {
        const parts: string[] = [];
        for (let i = 0; i < e.results.length; i++) parts.push(e.results[i]?.[0]?.transcript ?? "");
        const text = parts.join(" ").trim();
        if (text !== "") textRef.current(text);
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") setBlocked(true);
        setListening(false);
      };
      rec.onend = () => { setListening(false); recRef.current = null; };
      recRef.current = rec;
      setBlocked(false);
      rec.start();
      setListening(true);
    } catch {
      setListening(false); // fails soft: no dictation, the conversation goes on (E-21)
    }
  }, [env]);

  const toggle = useCallback(() => {
    if (!supported) return;
    if (recRef.current) { try { recRef.current.stop(); } catch { /* already stopped */ } return; }
    let seen = false;
    try { seen = window.localStorage.getItem(SPEECH_NOTE_KEY) === "seen"; } catch { /* storage blocked: show the note every time */ }
    if (!seen) { setNoteOpen(true); return; }
    start();
  }, [supported, start]);

  const confirmNote = useCallback(() => {
    try { window.localStorage.setItem(SPEECH_NOTE_KEY, "seen"); } catch { /* not remembered */ }
    setNoteOpen(false);
    start();
  }, [start]);

  return { supported, listening, blocked, noteOpen, toggle, confirmNote, cancelNote: () => setNoteOpen(false), dismissBlocked: () => setBlocked(false) };
}
