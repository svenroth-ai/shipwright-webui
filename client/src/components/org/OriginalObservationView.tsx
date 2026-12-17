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
  const outcome = observation?.provenance === "work-outcome";
  return (
    <section className="grid min-w-0 gap-3" aria-label="Original observation">
      <div className="org-actions">
        <button type="button" className="btn-outline btn-row-level" onClick={() => open ? close() : void load()} aria-expanded={open}>
          {open ? "Hide original" : "Check original"}
        </button>
      </div>
      {evidence.state === "loading" && <p role="status">Checking the original observation…</p>}
      {evidence.state === "unavailable" && (
        <>
          <p role="status">Original evidence unavailable.</p>
          {quote !== null && <div>Quote recorded in the proposal<blockquote className="m-0 break-words whitespace-pre-wrap">{quote}</blockquote></div>}
          <div className="org-actions"><button type="button" className="btn-outline btn-row-level" onClick={() => void load()}>Try again</button></div>
        </>
      )}
      {observation !== null && (
        <div className="grid min-w-0 gap-3">
          <div>
            <h3 className="font-medium">{outcome ? "Original assistant result" : "Original operator text"} · {observation.source === "codex" ? "Codex" : "Claude"}</h3>
            <blockquote className="m-0 break-words whitespace-pre-wrap">{observation.text}</blockquote>
            {observation.truncated && <p>{outcome ? "Assistant result" : "Operator text"} was shortened.</p>}
            {observation.project && <p>Project {observation.project}</p>}
          </div>
          {typeof observation.context === "string" && (
            <div>
              <h3 className="font-medium">Preceding assistant context (untrusted)</h3>
              <p className="break-words whitespace-pre-wrap">{observation.context}</p>
              {observation.contextTruncated && <p>Assistant context was shortened.</p>}
            </div>
          )}
          <div className="org-actions"><button type="button" className="btn-outline btn-row-level" onClick={() => void load()}>Check again</button></div>
        </div>
      )}
    </section>
  );
}
