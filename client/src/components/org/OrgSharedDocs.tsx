/*
 * OrgSharedDocs — the organization-documents panel (AC-1, between the
 * chart and the lead cards): GET/view-only tiles for `leadwright.json` (the
 * assistants view the server projects from it, assistant-sessions WU B1),
 * `conventions.md`, `principal.md`, `decision_log.md`. Each opens the same
 * read-only `OrgDocViewerModal`. The optional profile editor is separate.
 *
 * A fifth tile, `decisions-proposed.md` (FR-01.71 (F), iterate-2026-09-06-
 * decisions-proposed-countersign), is DELIBERATELY different: it opens the
 * dedicated, write-capable `OrgDecisionsProposedModal` instead — parsed
 * entries with a Countersign button each, never the generic viewer (which
 * stays read-only-only, per its own doc comment).
 */

import { useRef, useState } from "react";

import { fetchOrgChart, fetchOrgFileText } from "../../lib/orgApi";
import { PrincipalEditorButton } from "./PrincipalEditor";
import { OrgDocViewerModal } from "./OrgDocViewerModal";
import { OrgDecisionsProposedModal } from "./OrgDecisionsProposedModal";

interface Tile {
  path: string;
  label: string;
  meta: string;
  renderAs: "markdown" | "json" | "decisions";
  fetcher: () => Promise<string>;
}

// Leadwright's state file is not in the `/api/org/file` allowlist (it holds
// message bodies too): the tile fetches the typed `/api/org/org-chart`
// endpoint, i.e. the assistants view projected from `leadwright.json`, and
// stringifies it for the JSON viewer.
const TILES: Tile[] = [
  {
    path: "leadwright.json",
    label: "leadwright.json",
    meta: "Assistants",
    renderAs: "json",
    fetcher: () => fetchOrgChart().then((chart) => JSON.stringify(chart)),
  },
  {
    path: "conventions.md",
    label: "conventions.md",
    meta: "Shared working practices",
    renderAs: "markdown",
    fetcher: () => fetchOrgFileText("conventions.md"),
  },
  {
    path: "sharedprofile.md",
    label: "sharedprofile.md",
    meta: "Shared profile",
    renderAs: "markdown",
    fetcher: () => fetchOrgFileText("sharedprofile.md"),
  },
  {
    path: "decision_log.md",
    label: "decision_log.md",
    meta: "Decisions",
    renderAs: "decisions",
    fetcher: () => fetchOrgFileText("decision_log.md"),
  },
];

export function OrgSharedDocs() {
  const [openTile, setOpenTile] = useState<Tile | null>(null);
  const [decisionsProposedOpen, setDecisionsProposedOpen] = useState(false);
  // No Dialog.Trigger, so Radix has nothing to return focus to on close: hand it back to the opener.
  const proposedBtnRef = useRef<HTMLButtonElement>(null);

  return (
    <section className="org-panel" data-testid="org-shared-docs" aria-labelledby="org-docs-h">
      <div className="org-panel-h">
        <h2 id="org-docs-h">Organization documents</h2>
      </div>
      <div className="doctiles">
        {TILES.map((tile) => (
          <button
            type="button"
            key={tile.path}
            className="dtile org-card"
            data-testid={`org-shared-doc-view-${tile.path}`}
            onClick={() => setOpenTile(tile)}
          >
            <span className="dn">{tile.label}</span>
            <span className="org-meta">{tile.meta}</span>
          </button>
        ))}
        <button
          type="button"
          className="dtile org-card"
          ref={proposedBtnRef}
          data-testid="org-shared-doc-view-decisions-proposed.md"
          onClick={() => setDecisionsProposedOpen(true)}
        >
          <span className="dn">decisions-proposed.md</span>
          <span className="org-meta">Waiting decisions</span>
        </button>
      </div>
      <div className="org-card org-row"><PrincipalEditorButton /><PrincipalEditorButton conventions /></div>
      {openTile && (
        <OrgDocViewerModal
          open={openTile !== null}
          onOpenChange={(o) => !o && setOpenTile(null)}
          title={openTile.path === "decision_log.md" ? "Decisions" : openTile.label}
          queryKey={["org", "shared-doc", openTile.path]}
          fetcher={openTile.fetcher}
          renderAs={openTile.renderAs}
        />
      )}
      {decisionsProposedOpen && (
        <OrgDecisionsProposedModal
          open={decisionsProposedOpen}
          onOpenChange={(o) => {
            setDecisionsProposedOpen(o);
            if (!o) requestAnimationFrame(() => proposedBtnRef.current?.focus());
          }}
        />
      )}
    </section>
  );
}
