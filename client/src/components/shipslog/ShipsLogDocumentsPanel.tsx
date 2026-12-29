/*
 * ShipsLogDocumentsPanel — the Ship's-Log right column (iterate-2026-08-31-
 * shipslog-documents-panel, A16 follow-up): curated links to the project's
 * Requirements spec(s), Iterate mini-specs, Agent Docs and Compliance docs
 * — today only findable via the File Viewer or the Mission tab. Every row
 * opens the existing SmartViewerModal overlay (Radix Dialog); one shared
 * modal instance here, keyed by whichever row was last clicked.
 *
 * Read-only observer (Architecture rule 1) — this panel never writes
 * .shipwright/*; GET /api/external/projects/:id/shipslog-docs via
 * useShipsLogDocs. Semantic h2/h3 headings + a segmented control (ShipsLogSpecsTabs)
 * for full keyboard nav, per the design-approval accessibility pass.
 *
 * @covers FR-01.60
 */

import { useState } from "react";

import { useShipsLogDocs } from "../../hooks/useShipsLogDocs";
import { useIntentReport } from "../../hooks/useIntentReport";
import type { ShipsLogDocRow } from "../../lib/shipsLogDocsApi";
import { ShipsLogSpecsTabs } from "./ShipsLogSpecsTabs";
import { ShipsLogDocList } from "./ShipsLogDocList";
import { ChevronRight } from "lucide-react";
import { SmartViewerModal } from "../external/SmartViewer/SmartViewerModal";

interface GroupProps {
  title: string;
  loading: boolean;
  loadError: boolean;
  children: React.ReactNode;
}

function DocGroup({ title, loading, loadError, children }: GroupProps) {
  return (
    <div className="sheet">
      <div className="sheet-h">
        <h3 className="heading">{title}</h3>
      </div>
      <div className="sheet-body">
        {loading && <div className="doc-empty">Loading…</div>}
        {!loading && loadError && (
          <div className="doc-empty">Could not load {title.toLowerCase()}.</div>
        )}
        {!loading && !loadError && children}
      </div>
    </div>
  );
}

/**
 * One-line Architecture / Conventions updates that a merged run wrote as their
 * own small files (events-drop-files S5b); the next release adds them to the
 * documents. Shown only when there is something to show, so a project without
 * them looks exactly as before.
 */
function PendingDocUpdates({ rows, skipped, unreadable, onOpen }: {
  rows: ShipsLogDocRow[];
  skipped: number;
  unreadable: boolean;
  onOpen: (path: string) => void;
}) {
  if (rows.length === 0 && skipped === 0 && !unreadable) return null;
  return (
    <DocGroup title="Pending doc updates" loading={false} loadError={false}>
      <div className="doc-empty" data-testid="shipslog-pending-doc-note">
        {unreadable
          ? "The pending documentation updates could not be read."
          : "These lines are added to Architecture or Conventions at the next release."}
      </div>
      {unreadable ? null : (
        <div className="doc-list-scroll">
          <ShipsLogDocList rows={rows} emptyLabel="No pending doc updates." onOpen={onOpen} />
        </div>
      )}
      {skipped > 0 ? (
        <div className="doc-empty" data-testid="shipslog-pending-doc-skipped">
          {skipped === 1
            ? "One further file there is not a valid update and is not shown."
            : `${skipped} further files there are not valid updates and are not shown.`}
        </div>
      ) : null}
    </DocGroup>
  );
}

/**
 * The "Intent" entry (intent pyramid U9a): one row that opens the intent view.
 * Shown only when the project has an intent report to read (a valid one, or one
 * from a newer Shipwright that the view explains); a project without intent.md
 * looks exactly as before.
 */
function IntentEntry({ projectId, onOpen }: { projectId: string; onOpen: () => void }) {
  const { data } = useIntentReport(projectId);
  if (data?.status !== "ok" && data?.status !== "newer") return null;
  return (
    <DocGroup title="Intent" loading={false} loadError={false}>
      <button type="button" className="logentry" data-testid="shipslog-intent-entry" onClick={onOpen}>
        <span className="le-title">Intent</span>
        <ChevronRight className="le-chev" size={16} aria-hidden="true" />
      </button>
    </DocGroup>
  );
}

export function ShipsLogDocumentsPanel({
  projectId,
  onOpenIntent,
  query,
}: {
  projectId: string;
  /** The header search text; filters the iterate specs. */
  query?: string;
  /** Opens the intent view (owned by the page, shared with the log entries). */
  onOpenIntent?: () => void;
}) {
  const { data, isLoading, isError } = useShipsLogDocs(projectId);
  const [openPath, setOpenPath] = useState<string | null>(null);

  const bundle = data?.status === "ok" ? data : null;
  const loadError = isError || (!isLoading && !bundle);

  return (
    <div className="sl-docs" data-testid="shipslog-docs-panel">
      {/* iterate-2026-09-06-tablet-ipad-ux-pass: the panel is visually
          self-evident (three labeled groups) once it sits in its own
          scrollable column, so the redundant "Project documents" caption
          is dropped — kept as an sr-only heading so the region still has
          a name in the accessibility tree (h2, matches ShipsLogPage's h3
          group headings one level down). */}
      <h2 className="sl-lead sr-only">Project documents</h2>

      <DocGroup title="Specs" loading={isLoading} loadError={loadError}>
        <ShipsLogSpecsTabs
          requirements={bundle?.requirements ?? []}
          iterateSpecs={bundle?.iterateSpecs ?? []}
          onOpen={setOpenPath}
          query={query}
        />
      </DocGroup>

      <DocGroup title="Agent docs" loading={isLoading} loadError={loadError}>
        <div className="doc-list-scroll">
          <ShipsLogDocList
            rows={bundle?.agentDocs ?? []}
            emptyLabel="No agent docs found."
            onOpen={setOpenPath}
          />
        </div>
      </DocGroup>

      <DocGroup title="Compliance" loading={isLoading} loadError={loadError}>
        <div className="doc-list-scroll">
          <ShipsLogDocList
            rows={bundle?.compliance ?? []}
            emptyLabel="No compliance docs found."
            onOpen={setOpenPath}
          />
        </div>
      </DocGroup>

      {onOpenIntent ? <IntentEntry projectId={projectId} onOpen={onOpenIntent} /> : null}

      <PendingDocUpdates
        rows={bundle?.pendingDocUpdates ?? []}
        skipped={bundle?.skippedDocUpdates ?? 0}
        unreadable={bundle?.pendingDocUpdatesUnreadable ?? false}
        onOpen={setOpenPath}
      />

      {openPath && (
        <SmartViewerModal
          open
          onOpenChange={(o) => {
            if (!o) setOpenPath(null);
          }}
          projectId={projectId}
          path={openPath}
          title={
            openPath.startsWith("sw-document:")
              ? [bundle?.requirements, bundle?.iterateSpecs, bundle?.agentDocs, bundle?.compliance]
                  .flatMap((rows) => rows ?? [])
                  .find((row) => row.path === openPath)?.label
              : undefined
          }
        />
      )}
    </div>
  );
}
