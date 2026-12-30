import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Mic, Square, X } from "lucide-react";
import { canRecordDictation, transcribeDictation, useDictationAvailability } from "../../lib/dictationApi";

const MAX_BYTES = 20 * 1024 * 1024;
const MAX_SECONDS = 120;
const MAX_WAIT = 200_000;
let recordingOwner: symbol | undefined;
const FORMATS = ["audio/webm;codecs=opus", "audio/mp4", "audio/ogg;codecs=opus", "audio/wav"];

interface ComparisonCapture {
  ready: boolean;
  revision: string;
  run: (clip: Blob, revision: string, signal: AbortSignal) => Promise<void>;
}

export type DictationState = "idle" | "requesting" | "recording" | "processing" | "failed";
export interface DictationCaptureHandle { stop: () => void }

type Props = {
  active?: boolean;
  onStart?: () => void;
  label?: string;
  editableTranscript?: boolean;
  onPendingChange?: (pending: boolean) => void;
  onStateChange?: (state: DictationState) => void;
  onDiscard?: () => void;
  captureRef?: Ref<DictationCaptureHandle>;
  sendAfterText?: boolean;
  canStart?: () => boolean;
} & ({ onText: (text: string) => void; comparison?: undefined } | { comparison: ComparisonCapture; onText?: undefined });

export function DictationControl({ active = true, onText, onStart, label = "message", editableTranscript = false, onPendingChange, onStateChange, onDiscard, captureRef, sendAfterText = false, canStart, comparison }: Props) {
  const view = useDictationAvailability(active && !comparison);
  const ready = comparison ? comparison.ready : !!view?.settings.enabled && view.ready;
  const revision = comparison?.revision ?? view?.revision;
  const [state, setStateValue] = useState<DictationState>("idle");
  const pendingCallback = useRef(onPendingChange);
  pendingCallback.current = onPendingChange;
  const stateCallback = useRef(onStateChange);
  stateCallback.current = onStateChange;
  const setState = (next: DictationState) => {
    pendingCallback.current?.(next !== "idle");
    stateCallback.current?.(next);
    setStateValue(next);
  };
  const [error, setError] = useState("");
  const [reviewText, setReviewText] = useState<string>();
  const owner = useRef(Symbol("dictation"));
  const control = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (editableTranscript && state !== "idle") control.current?.scrollIntoView({block:"nearest", inline:"nearest"});
  }, [editableTranscript, state]);
  const releaseOwner = () => { if (recordingOwner === owner.current) recordingOwner = undefined; };
  const [seconds, setSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const meter = useRef<{ context: AudioContext; analyser: AnalyserNode; samples: Uint8Array<ArrayBuffer> } | undefined>(undefined);
  const recorder = useRef<MediaRecorder | undefined>(undefined);
  const clip = useRef<{ data: Blob; revision: string; text?: string } | undefined>(undefined);
  const attempt = useRef(0);
  const controller = useRef<AbortController | undefined>(undefined);
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const callback = useRef(onText);
  callback.current = onText;

  function releaseMeter() {
    const audio = meter.current;
    meter.current = undefined;
    if (audio) void audio.context.close().catch(() => undefined);
  }
  function release() {
    releaseOwner();
    releaseMeter();
    const rec = recorder.current;
    recorder.current = undefined;
    rec?.stream.getTracks().forEach(track => track.stop());
    if (rec?.state !== "inactive") rec?.stop();
    clearTimeout(timeout.current);
    controller.current?.abort();
  }
  function cancel() {
    onDiscard?.();
    attempt.current++;
    release();
    clip.current = undefined;
    setState("idle");
    setError("");
    setReviewText(undefined);
  }
  useEffect(() => () => { attempt.current++; release(); clip.current = undefined; pendingCallback.current?.(false); }, []);
  useEffect(() => { if (!active) cancel(); }, [active]);

  async function transcribe() {
    const captured = clip.current;
    if (!captured) return;
    if (recordingOwner && recordingOwner !== owner.current) { setError("Finish the other recording first."); return; }
    recordingOwner = owner.current;
    if (captured.text === undefined && (!ready || revision !== captured.revision)) {
      setError("Dictation settings changed. Discard this recording and record again.");
      setState("failed");
      releaseOwner();
      return;
    }
    const id = ++attempt.current;
    const abort = new AbortController();
    controller.current = abort;
    setState("processing");
    setError("");
    timeout.current = setTimeout(() => abort.abort(), comparison ? MAX_WAIT * 3 : MAX_WAIT);
    try {
      if (comparison) {
        await comparison.run(captured.data, captured.revision, abort.signal);
        if (id !== attempt.current) return;
      } else {
        const text = captured.text ?? await transcribeDictation(captured.data, captured.revision, abort.signal);
        captured.text = text;
        if (id !== attempt.current) return;
        if (!text.trim()) throw new Error("No speech was recognised. Try again or discard the recording.");
        callback.current?.(text);
      }
      clip.current = undefined;
      setReviewText(undefined);
      setState("idle");
    } catch (cause) {
      if (id !== attempt.current) return;
      setError(abort.signal.aborted ? "Transcription timed out. Retry or discard the recording." : cause instanceof Error ? cause.message : "Transcription failed. Try again.");
      if (editableTranscript && captured.text !== undefined) setReviewText(captured.text);
      setState("failed");
    } finally {
      if (id === attempt.current) { clearTimeout(timeout.current); releaseOwner(); }
    }
  }

  async function start() {
    if (!active || !ready || revision === undefined || canStart?.() === false) return;
    if (recordingOwner) { setError("Finish the other recording first."); return; }
    recordingOwner = owner.current;
    const id = ++attempt.current;
    onStart?.();
    setError("");
    setState("requesting");
    setSeconds(0);
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (id !== attempt.current) { stream.getTracks().forEach(track => track.stop()); return; }
      const format = FORMATS.find(value => MediaRecorder.isTypeSupported(value));
      const rec = new MediaRecorder(stream, format ? { mimeType: format } : undefined);
      recorder.current = rec;
      const chunks: Blob[] = [];
      let bytes = 0;
      rec.ondataavailable = event => {
        if (id !== attempt.current || !event.data.size) return;
        bytes += event.data.size;
        if (bytes <= MAX_BYTES) chunks.push(event.data);
        else {
          cancel();
          setError("Recording is too large. Try a shorter dictation.");
        }
      };
      rec.onerror = () => { if (id === attempt.current) { cancel(); setError("Recording failed. Try again."); } };
      rec.onstop = () => {
        stream?.getTracks().forEach(track => track.stop());
        releaseMeter();
        if (id !== attempt.current) return;
        recorder.current = undefined;
        const data = new Blob(chunks, { type: rec.mimeType || chunks[0]?.type });
        if (!data.size) { releaseOwner(); setState("idle"); setError("No audio was recorded. Try again."); return; }
        clip.current = { data, revision };
        void transcribe();
      };
      rec.start(1000);
      try {
        const context = new AudioContext();
        const analyser = context.createAnalyser();
        analyser.fftSize = 256;
        context.createMediaStreamSource(stream).connect(analyser);
        meter.current = { context, analyser, samples: new Uint8Array(analyser.fftSize) };
        void context.resume().catch(() => undefined);
      } catch { /* A meter is optional; recording still works. */ }
      setState("recording");
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (id !== attempt.current) return;
      releaseOwner();
      setState("idle");
      setError("Microphone unavailable. Check browser permission and try again.");
    }
  }
  function stop() {
    const rec = recorder.current;
    if (rec?.state === "recording") rec.stop();
  }
  useImperativeHandle(captureRef, () => ({ stop }), [stop]);
  useEffect(() => {
    if (state !== "recording") return;
    const started = Date.now();
    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - started) / 1000);
      setSeconds(elapsed);
      const audio = meter.current;
      if (audio) {
        audio.analyser.getByteTimeDomainData(audio.samples);
        const energy = audio.samples.reduce((sum, value) => sum + (value - 128) ** 2, 0);
        setLevel(Math.min(100, Math.sqrt(energy / audio.samples.length) * 3));
      }
      if (elapsed >= MAX_SECONDS) stop();
    }, 250);
    return () => clearInterval(interval);
  }, [state]);

  if (!active || (!canRecordDictation() && state === "idle") || (!ready && state === "idle" && !error)) return null;
  return <div ref={control} className="dictation-control" data-state={state}>
    {state === "idle" && ready && <button type="button" className={comparison ? "btn-primary dictation-compare-record" : "chat-icon-btn"} aria-label={comparison ? "Record sample" : `Dictate ${label}`} title={`Dictate ${label}`} onClick={() => { void start(); }}><Mic size={17} aria-hidden="true" />{comparison && " Record sample"}</button>}
    {state === "recording" && <><span className="dictation-meter" aria-hidden="true"><span style={{ width: `${level}%` }} /></span><span role="status" className="dictation-elapsed">Recording {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}</span><button type="button" className={comparison ? "btn-outline dictation-compare-record" : "chat-icon-btn"} aria-label="Stop recording" onClick={stop}><Square size={15} aria-hidden="true" />{comparison && " Stop"}</button></>}
    {state === "requesting" && <span role="status">Opening microphone…</span>}
    {state === "processing" && <span role="status">{comparison ? "Comparing models…" : sendAfterText ? "Transcribing before sending…" : "Transcribing…"}</span>}
    {state === "failed" && editableTranscript && reviewText !== undefined && <textarea aria-label={`Edit dictated ${label}`} className="dictation-transcript" value={reviewText} onChange={event => { setReviewText(event.target.value); if (clip.current) clip.current.text = event.target.value; }} />}
    {state === "failed" && <button type="button" className="chat-notice-btn" onClick={() => { void transcribe(); }}>Retry</button>}
    {state !== "idle" && <button type="button" className={comparison ? "btn-outline dictation-compare-record" : "chat-icon-btn"} aria-label="Discard recording" onClick={cancel}><X size={16} aria-hidden="true" />{comparison && " Discard"}</button>}
    {error && <span role="alert" className="dictation-error">{error}</span>}
  </div>;
}
