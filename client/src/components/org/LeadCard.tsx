/*
 * LeadCard — the five-block `.rcard2` lead card (iterate spec AC-2). Block
 * order is a PROMISE (a future per-lead detail page is this same card
 * enlarged) — each block carries `data-block` so component tests assert
 * DOM order directly, never a snapshot.
 *
 * Every unmeasured figure renders the literal text "not measured" — never
 * a blank, a zero, a dash, or a spinner (AC-3). `parallel` and `projects`
 * are PERMANENTLY not-measured this iterate (no data source — see the
 * iterate spec's Stats source table); they must never read from
 * `manages.length` or any other inferred value.
 */

import { useState, type ReactNode } from "react";
import { ChevronRight, MessagesSquare } from "lucide-react";
import { AssistantAvatar } from "./assistant/assistantBits";
import { Link } from "react-router-dom";

import type { LeadCadenceView, LeadRoleView, LeadRosterEntry } from "../../lib/orgApi";
import { fetchLeadLearnings } from "../../lib/orgApi";
import { usageLabel, usageNoteText, usageValueText } from "./leadUsageDisplay";
import { NowLine, statusBadge } from "./leadNowDisplay";
import { LeadRegisterFinding } from "./LeadRegisterFinding";
import { OrgDocViewerModal } from "./OrgDocViewerModal";
import { AuditLogModal } from "./AuditLogModal";

const AVATAR_ICON = (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 8V4H8" />
    <rect width="16" height="12" x="4" y="8" rx="2" />
    <path d="M2 14h2M20 14h2M15 13v2M9 13v2" />
  </svg>
);

function roleText(role: LeadRoleView): string {
  return role.measured ? role.text : "not measured";
}

function cadenceText(cadence: LeadCadenceView): string {
  return cadence.measured ? cadence.text : "not measured";
}

/**
 * `reportsToName` is the parent assistant's display name, resolved by the
 * caller from the roster (assistant-sessions WU B2); the raw id is the
 * fallback when the parent is not on the roster. `pageHref` (WU 14B) turns
 * the name into a link to the assistant's own page; the caller must render
 * the card inside a router when it passes one. `threads` (the question
 * rounds) sits between the facts and the file buttons.
 */
export function LeadCard({ lead, reportsToName, pageHref, threads, compact = false }: { lead: LeadRosterEntry; reportsToName?: string; pageHref?: string; threads?: ReactNode; compact?: boolean }) {
  const badge = statusBadge(lead.now);
  const usageNote = usageNoteText(lead.usage);
  const [learningsOpen, setLearningsOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);

  const [detailsOpen, setDetailsOpen] = useState(false);
  return (
    <div className={compact ? "rcard2 org-card lead-card-compact" : "rcard2 org-card"} data-testid="lead-card" data-lead-id={lead.leadId}>
      {/* Block 1 — Header: avatar, name, "<Domain> — reports to <parent|you>", status badge, pause switch. */}
      <div className="rh" data-block="header" data-testid="lead-card-header">
        {compact ? <AssistantAvatar name={lead.name} stage={lead.stage} /> : <span className="av2" aria-hidden="true">{AVATAR_ICON}</span>}
        <span className="id">
          <span className="nm2">
            {pageHref === undefined ? (
              lead.name
            ) : (
              <Link to={pageHref} state={{ from: "/org" }} className="hover:underline" data-testid="lead-page-link">
                {lead.name}
              </Link>
            )}
          </span>
          <span className="org-meta" data-testid="lead-reports-to">
            {compact ? "Reports to" : `${lead.domain} — reports to`} {lead.reportsTo === null ? "you" : (reportsToName ?? lead.reportsTo)}
          </span>
          {!compact && <span className="org-meta" aria-hidden="true"> · </span>}
          {/* Stage and active state from leadwright.json (assistant-sessions WU B1). */}
          <span className="org-meta" data-testid="lead-stage-status">
            {compact ? lead.stage[0].toUpperCase() + lead.stage.slice(1) : `Stage: ${lead.stage} · ${lead.status === "active" ? "active" : "inactive"}`}
          </span>
        </span>
        <span className="ctl">
          <span className={badge.className} data-testid="lead-status-badge">
            {compact && lead.status === "inactive" ? "Inactive" : badge.label}
          </span>
          {compact ? lead.status === "active" && <Link className="lead-card-chat" to={`/chat?assistant=${encodeURIComponent(lead.leadId)}`} aria-label={`Chat with ${lead.name}`}><MessagesSquare size={18} aria-hidden="true"/></Link> : <button
            type="button"
            className="switch"
            disabled
            aria-label="Pause — no route exists yet"
            title="Pause — no route exists yet"
            data-testid="lead-pause-switch"
          >
            <i />
          </button>}
        </span>
      </div>

      {compact && <button type="button" className="lead-card-details-toggle" aria-expanded={detailsOpen} onClick={()=>setDetailsOpen(value=>!value)}>Details <ChevronRight size={16} aria-hidden="true" /></button>}
      <div className={compact ? "lead-card-details" : "contents"} hidden={compact && !detailsOpen}>
      {/* Block 2 — Role: the assistant's skill and what it hands on (WU B1). */}
      <div className="rolebox" data-block="role" data-testid="lead-card-role">
        <b>Role.</b> {roleText(lead.role)}
      </div>

      {/* Block 3 — Now: running / resting / needs-attention / not-measured,
          plus the beat-register finding (FR-04.41) when there's one to
          show — an open/fault/unknown register status, never for "clear". */}
      <div data-block="now" data-testid="lead-card-now">
        <NowLine now={lead.now} />
        <LeadRegisterFinding leadId={lead.leadId} register={lead.register} />
      </div>

      {/* Block 4 — Stats: cadence, parallel, N-day consumed spend, projects, runs. */}
      <div data-block="stats" data-testid="lead-card-stats">
        <div className="statrow">
          <span className="stat">
            <span className="k">Cadence</span>
            <span className={`v${lead.cadence.measured ? "" : " unmeasured"}`}>
              {cadenceText(lead.cadence)}
            </span>
          </span>
          <span className="stat">
            <span className="k">Parallel</span>
            <span className="v unmeasured">not measured</span>
          </span>
          <span className="stat">
            <span className="k">{usageLabel(lead.usage)}</span>
            <span
              className={`v${
                !lead.usage.measured ? " unmeasured" : lead.usage.anyNotMeasured ? " partial" : ""
              }`}
            >
              {usageValueText(lead.usage)}
            </span>
          </span>
          <span className="stat">
            <span className="k">Projects</span>
            <span className="v unmeasured">not measured</span>
          </span>
          <span className="stat">
            <span className="k">Runs</span>
            <span className={`v${lead.usage.measured ? "" : " unmeasured"}`}>
              {lead.usage.measured ? lead.usage.runCount : "not measured"}
            </span>
          </span>
        </div>
        {usageNote && (
          <div className="usagenote" data-testid="lead-usage-note">
            {usageNote}
          </div>
        )}
      </div>

      {threads}

      {/* Block 5 — Docs: learnings.md (view), audit.jsonl (view). No charter tile
          since assistant-sessions WU B2: an assistant has a skill, not a charter. */}
      <div className="docs" data-block="docs" data-testid="lead-card-docs">
        <button type="button" className="ax-btn2" data-testid="lead-learnings-view" onClick={() => setLearningsOpen(true)}>
          learnings.md: View
        </button>
        <button type="button" className="ax-btn2" data-testid="lead-audit-view" onClick={() => setAuditOpen(true)}>
          audit.jsonl: Open log
        </button>
      </div>

      </div>
      {learningsOpen && (
        <OrgDocViewerModal
          open={learningsOpen}
          onOpenChange={setLearningsOpen}
          title={`${lead.leadId}/learnings.md`}
          queryKey={["org", "lead-learnings", lead.leadId]}
          fetcher={() => fetchLeadLearnings(lead.leadId)}
        />
      )}
      {auditOpen && <AuditLogModal open={auditOpen} onOpenChange={setAuditOpen} leadId={lead.leadId} />}
    </div>
  );
}
