/*
 * ShipsLogSpecsTabs — the Specs group of the Ship's-Log Documents panel
 * (iterate-2026-08-31-shipslog-documents-panel), two segments:
 *   Requirements — the per-planning-section ur-spec(s)
 *                  (.shipwright/planning/<section>/spec.md)
 *   Iterate      — the flat *.md mini-specs under
 *                  .shipwright/planning/iterate/, filtered by the header
 *                  search (FR-01.38); typing there switches to this segment
 *
 * Deliberately two SEPARATE tabs, not one merged list (Sven, design
 * approval round 4→5): they answer different questions — "what did we
 * commit to" vs. "what changed, run by run" — and the Iterate list is two
 * orders of magnitude larger (~230 files vs. 1 today), so merging them
 * would bury the Requirements row under search noise.
 *
 * @covers FR-01.60
 */

import { useEffect, useMemo, useRef, useState } from "react";

import { SegmentedControl } from "../common/SegmentedControl";

import { ShipsLogDocList } from "./ShipsLogDocList";
import type { ShipsLogDocRow } from "../../lib/shipsLogDocsApi";

interface Props {
  requirements: ShipsLogDocRow[];
  iterateSpecs: ShipsLogDocRow[];
  onOpen: (path: string) => void;
  /** The header search text. */
  query?: string;
}

type Tab = "requirements" | "iterate";

const TABS = [
  { value: "requirements", label: "Requirements", testId: "shipslog-specs-tab-requirements" },
  { value: "iterate", label: "Iterate", testId: "shipslog-specs-tab-iterate" },
] as const;

export function ShipsLogSpecsTabs({ requirements, iterateSpecs, onOpen, query = "" }: Props) {
  const [tab, setTab] = useState<Tab>("requirements");
  const [seenQuery, setSeenQuery] = useState("");
  if (query !== seenQuery) {
    setSeenQuery(query);
    if (query.trim()) setTab("iterate");
  }

  // In one column the results sit below the logbook: bring them into view.
  // Only the page's own scroller moves — scrollIntoView would also shift the
  // clipped shell around it and push the title bar off the screen.
  const ref = useRef<HTMLDivElement>(null);
  const searching = query.trim() !== "";
  const scrolled = useRef(false);
  useEffect(() => {
    const card = ref.current?.closest<HTMLElement>(".sheet");
    if (!searching) scrolled.current = false;
    // once per search: a later refresh of the list must not move the page again
    if (!searching || !card || scrolled.current) return;
    scrolled.current = iterateSpecs.length > 0;
    const page = card.closest<HTMLElement>(".sl-page");
    const column = card.closest<HTMLElement>(".sl-docs");
    if (page && getComputedStyle(page).overflowY === "auto") {
      page.scrollTop += card.getBoundingClientRect().top - page.getBoundingClientRect().top - 16;
    } else if (column) {
      column.scrollTop = 0;
    }
    // the count: a document list that arrives late still gets its scroll
  }, [searching, iterateSpecs.length]);

  const filteredIterate = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return iterateSpecs;
    return iterateSpecs.filter((row) => row.label.toLowerCase().includes(q));
  }, [iterateSpecs, query]);

  return (
    <div ref={ref} data-testid="shipslog-specs-tabs">
      <div className="doc-seg">
        <SegmentedControl<Tab> options={TABS} value={tab} onChange={setTab} label="Specs" />
      </div>
      <div className="doc-list-scroll" data-testid={`shipslog-specs-panel-${tab}`}>
        {tab === "requirements" ? (
          <ShipsLogDocList rows={requirements} emptyLabel="No requirements spec found yet." onOpen={onOpen} />
        ) : (
          <ShipsLogDocList
            rows={filteredIterate}
            emptyLabel={searching ? "No matching iterate specs." : "No iterate specs yet."}
            onOpen={onOpen}
          />
        )}
      </div>
    </div>
  );
}
