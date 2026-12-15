import { useEffect, useRef, useState } from "react";

import { fetchOriginalObservation, type OriginalObservation } from "../../lib/observationApi";
import type { ProposedDecisionEntry } from "../../lib/orgDecisionsApi";

type Evidence = { state: "closed" | "loading" | "unavailable" } | { state: "visible"; observation: OriginalObservation };

export function OriginalObservationView({ entry, quote }: { entry: ProposedDecisionEntry; quote: string | null }) {
  const [evidence, setEvidence] = useState<Evidence>({ state: "closed" });
  const current = useRef<AbortController | null>(null);
  useEffect(() => () => current.current?.abort(), []);

  function close() {
    current.current?.abort();
    setEvidence({ state: "closed" });
  }

  async function load() {
    current.current?.abort();
    const request = new AbortController();
    current.current = request;
    setEvidence({ state: "loading" });
    const observation = await fetchOriginalObservation(entry, request.signal).catch(() => null);
    if (request.signal.aborted) return;
    setEvidence(observation === null ? { state: "unavailable" } : { state: "visible", observation });
  }

  const open = evidence.state !== "closed";
  const observation = evidence.state === "visible" ? evidence.observation : null;
  return (
    <section aria-label="Original observation">
      <button type="button" className="btn-secondary" onClick={() => open ? close() : void load()} aria-expanded={open}>
        {open ? "Hide original" : "Check original"}
      </button>
      {evidence.state === "loading" && <p role="status">Checking the original observation…</p>}
      {evidence.state === "unavailable" && (
        <>
          <p role="status">Original evidence unavailable.</p>
          {quote !== null && <div>Quote recorded in the proposal<blockquote className="m-0 break-words whitespace-pre-wrap">{quote}</blockquote></div>}
          <button type="button" className="btn-secondary" onClick={() => void load()}>Try again</button>
        </>
      )}
      {observation !== null && (
        <div className="mt-2 space-y-2">
          <div>
            <h3 className="font-medium">Original operator text · {observation.source === "codex" ? "Codex" : "Claude"}</h3>
            <blockquote className="m-0 break-words whitespace-pre-wrap">{observation.text}</blockquote>
            {observation.truncated && <p>Operator text was shortened.</p>}
            {observation.project && <p>Project {observation.project}</p>}
          </div>
          {typeof observation.context === "string" && (
            <div>
              <h3 className="font-medium">Preceding assistant context (untrusted)</h3>
              <p className="break-words whitespace-pre-wrap">{observation.context}</p>
              {observation.contextTruncated && <p>Assistant context was shortened.</p>}
            </div>
          )}
          <button type="button" className="btn-secondary" onClick={() => void load()}>Check again</button>
        </div>
      )}
    </section>
  );
}
