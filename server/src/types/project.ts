/**
 * Mirror of `client/src/types/project.ts` — keep in sync.
 *
 * Server's wire-shape view of Project. Server-derived fields (`mode`,
 * `hasPreview`, `adopted`, `synthesized`) ARE produced server-side
 * and forwarded to the client; the duplication is therefore a clean
 * boundary, not redundancy.
 *
 * Drift between the two copies surfaces at the JSON boundary. The
 * `no-cross-package-imports.test.ts` drift-guard prevents
 * re-introduction of cross-package imports.
 *
 * See ADR-080 + `.shipwright/planning/iterate/2026-05-09-tsc-baseline-fix.md`.
 */

import type { KanbanStatus } from "./task.js";
import type { AutonomyOption } from "./settings.js";

export type ProjectStatus = "active" | "archived" | "error";

/**
 * Iterate 14.0 — derived on the server from shipwright_run_config.json
 * by getProjectMode(). Drives WebUI affordances:
 *   pipeline   → default SDLC flow (phase dropdown visible, standard header)
 *   iterate    → pipeline finished, further work is iteration (no phase dropdown)
 *   standalone → no run_config present (ad-hoc project, info message shown)
 */
export type ProjectMode = "pipeline" | "iterate" | "standalone";

/** Which Shipwright a project uses: 1.0 is the plugin set, 2.0 the `sw` command line. */
export type ShipwrightVersion = "1.0" | "2.0";

export interface ProjectSettings {
  phaseToStatusMapping?: Record<string, KanbanStatus>;
  claudePluginDirs?: string[];
  autonomy?: AutonomyOption;
  envVars?: Record<string, string>;
  /** Iterate 14.8.2 — custom project color for the Kanban strip. */
  color?: string;
  /** Absent means "1.0". */
  shipwrightVersion?: ShipwrightVersion;
}

export interface Project {
  id: string;
  name: string;
  path: string;
  profile: string;
  status: ProjectStatus;
  lastActive: string;
  settings?: ProjectSettings;
  createdAt: string;
  /**
   * Server-derived from shipwright_run_config.json via getProjectMode().
   * Present in API responses; not stored in projects.json.
   */
  mode?: ProjectMode;
  /**
   * Iterate 14.1 — server-derived flag, true when the project's profile
   * declares a `dev_server.command`. Drives the Preview button in the
   * KanbanPage header. Present in API responses; not stored in projects.json.
   */
  hasPreview?: boolean;
  /**
   * 2026-04-23 — server-derived, true iff `<path>/shipwright_run_config.json`
   * exists. Drives visibility of the one-shot `adopt` phase in NewIssueModal:
   * once a project is adopted, the Adopt option disappears because
   * `/shipwright-adopt` refuses to run a second time. Synthesized and
   * adopt-less projects come back as `false`. Present in API responses;
   * not stored in projects.json.
   */
  adopted?: boolean;
  /**
   * Iterate 3 section 02 — true for the synthesized "Unassigned" pseudo-
   * project (id = "unassigned"). ProjectManager.getAll() appends this row
   * on the fly when any task references a non-real project. Never
   * persisted to projects.json. Client renders muted + suppresses edit /
   * delete affordances. ADR-037.
   */
  synthesized?: boolean;
  /**
   * iterate-2026-10-30-central-data-default — user-chosen, STORED in
   * projects.json. Default (absent/false): the webui keeps ITS OWN per-project
   * files (actions.json, pasted screenshots) in the central data dir. When
   * true they live in the repo (`<path>/.shipwright-webui/`), e.g. so a team
   * can share an actions.json. Never restricts the user's own work in the repo.
   * (Replaces the 2026-10-29 `standalone` flag; not `ProjectMode` "standalone".)
   */
  shared?: boolean;
}
