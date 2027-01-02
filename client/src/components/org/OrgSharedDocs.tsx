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
import { BookOpen, Files, Inbox, User, Folder } from "lucide-react";
import { useLocation, useSearchParams } from "react-router-dom";
import { useWidthClass } from "../../hooks/useWidthClass";
import { NavList } from "../common/NavList";
import { SettingsSideNav } from "../settings/SettingsSideNav";

import { fetchOrgChart, fetchOrgFileText, type OrgChartView } from "../../lib/orgApi";
import { OrgContexts } from "./OrgContexts";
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

const sections = [
  {id:"profile",label:"Shared profile",icon:User},
  {id:"practices",label:"Working practices",icon:BookOpen},
  {id:"contexts",label:"Contexts",icon:Folder},
  {id:"decisions",label:"Decisions",icon:Inbox},
  {id:"files",label:"Organization files",icon:Files},
] as const;

export function OrgSharedDocs({chart}: {chart?:OrgChartView} = {}) {
  const [openTile, setOpenTile] = useState<Tile | null>(null);
  const [decisionsProposedOpen, setDecisionsProposedOpen] = useState(false);
  // No Dialog.Trigger, so Radix has nothing to return focus to on close: hand it back to the opener.
  const proposedBtnRef = useRef<HTMLButtonElement>(null);
  const phone=useWidthClass()==="compact";
  const [params]=useSearchParams();
  const {state}=useLocation();
  const chosen=sections.find(section=>section.id===params.get("shared"));
  const selected=chosen??(!phone ? sections[0] : undefined);
  const destination=(id:string)=>"?tab=shared&shared="+id;
  const tileButton=(tile:Tile)=><button type="button" className={selected?.id==="files"?"dtile org-card":"btn-outline"} data-testid={"org-shared-doc-view-"+tile.path} onClick={()=>setOpenTile(tile)}><span className={selected?.id==="files"?"dn":undefined}>{selected?.id === "files" ? tile.label : "View " + tile.meta.toLowerCase()}</span></button>;
  const proposedButton=<button type="button" className={selected?.id==="files"?"dtile org-card":"btn-outline"} ref={proposedBtnRef} data-testid="org-shared-doc-view-decisions-proposed.md" onClick={()=>setDecisionsProposedOpen(true)}><span className={selected?.id==="files"?"dn":undefined}>{selected?.id==="files" ? "decisions-proposed.md" : "Waiting decisions"}</span></button>;

  return (
    <>
      <section className="org-studio-shared" data-testid="org-shared-docs" aria-label="Shared settings">
        {phone ? !selected && <NavList items={sections.map(section=>({...section,to:destination(section.id),state,replace:true}))} label="Shared settings"/> :
          <SettingsSideNav sections={[...sections]} activeId={selected?.id} destination={destination} state={state}/>}
        {selected && <div className="org-studio-shared-content">
          <section className="org-studio-shared-card">
            <h2>{selected.label}</h2>
            {selected.id==="profile" && <>
              <p>All assistants can use this profile to understand how you like to work.</p>
              <div className="org-studio-shared-actions"><PrincipalEditorButton primary/>{tileButton(TILES[2])}</div>
            </>}
            {selected.id==="practices" && <>
              <p>Shared working practices describe how your assistants work together.</p>
              <div className="org-studio-shared-actions"><PrincipalEditorButton conventions primary/>{tileButton(TILES[1])}</div>
            </>}
            {selected.id==="contexts" && <OrgContexts chart={chart} />}
            {selected.id==="decisions" && <>
              <p>Review pending decisions and see the decisions that have already been made.</p>
              <div className="org-studio-shared-actions">{proposedButton}{tileButton(TILES[3])}</div>
            </>}
            {selected.id==="files" && <div className="org-studio-shared-actions">{TILES.map(tile=><div key={tile.path}>{tileButton(tile)}</div>)}{proposedButton}</div>}
          </section>
        </div>}
      </section>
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
    </>
  );
}
