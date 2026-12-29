/*
 * project-check.ts — may a full session start in this folder? (FR-01.82).
 *
 * The folder must be on the operator's start list for this assistant (byte for
 * byte), be its own real path, be a registered project and be trusted by Claude
 * Code. Never: the home folder or above, anything that overlaps a folder
 * holding settings, secrets or this program's data, or anything the assistant
 * may write to. No assistant at all may be able to write the whole project or
 * its `.claude` folder (it could plant hooks or instructions first). When any
 * assistant may write into the leads folder, the state file that carries the
 * approval cannot be trusted and nothing starts.
 */
import { realpathSync, statSync } from "node:fs";
import path from "node:path";

import { isWithin } from "../../core/campaign-paths.js";
import type { WorkSnapshot } from "../../core/leadwright-work-state.js";
import type { FolderTrust } from "../assistant-start/folder-trust.js";
import type { WorkErrorCode } from "./errors.js";
import { shipwrightVersionOf } from "../../core/shipwright-version.js";

export interface WorkProject {
  id: string;
  path: string;
  synthesized?: boolean;
  settings?: { shipwrightVersion?: "1.0" | "2.0" };
}

export interface ProjectCheckDeps {
  projects: () => WorkProject[];
  folderTrust: (folder: string) => FolderTrust;
  homeDir: string;
  leadsRoot: string;
  /** Folders no session is started in, below or above. */
  protectedDirs: string[];
}

export type ProjectVerdict = { ok: true; folder: string; projectId: string } | { ok: false; error: WorkErrorCode; detail: string };

const refuse = (detail: string): ProjectVerdict => ({ ok: false, error: "project_not_allowed", detail });

/** The real path; for a folder that does not exist yet, that of its nearest existing parent plus the rest. */
function real(folder: string): string {
  let at = path.resolve(folder);
  const rest: string[] = [];
  for (;;) {
    try {
      return path.join(realpathSync.native(at), ...rest);
    } catch {
      const parent = path.dirname(at);
      if (parent === at) return path.resolve(folder);
      rest.unshift(path.basename(at));
      at = parent;
    }
  }
}

/** True when a registered project at this folder is set to Shipwright 2.0. */
export function isSwFolder(projects: WorkProject[], folder: string): boolean {
  return projects.some((p) => real(p.path) === real(folder) && shipwrightVersionOf(p.settings) === "2.0");
}

const overlaps = (a: string, b: string): boolean => isWithin(a, b) || isWithin(b, a);

/** True when `folder` is still its own real path and a directory (checked again right before the spawn). */
export function isOwnRealFolder(folder: string): boolean {
  try {
    return realpathSync.native(folder) === folder && statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

function writeRootsOf(assistant: unknown): string[] | null {
  const roots = (assistant as { writeRoots?: unknown } | undefined)?.writeRoots;
  if (roots === undefined) return [];
  if (!Array.isArray(roots) || !roots.every((r) => typeof r === "string" && path.isAbsolute(r))) return null;
  return roots as string[];
}

export function checkProject(project: string, assistantId: string, snapshot: WorkSnapshot, deps: ProjectCheckDeps): ProjectVerdict {
  const listed = Object.hasOwn(snapshot.startProjects, assistantId) ? snapshot.startProjects[assistantId] : undefined;
  if (!Array.isArray(listed) || !listed.includes(project)) return refuse("not on this assistant's start list");
  if (!path.isAbsolute(project) || project.startsWith("\\\\") || project.startsWith("//")) return refuse("not a local absolute folder");
  if (!isOwnRealFolder(project)) return refuse("not a folder under its own real path");
  const leads = real(deps.leadsRoot);
  if (isWithin(project, real(deps.homeDir))) return refuse("the home folder or a folder above it");
  if ([leads, ...deps.protectedDirs.map(real)].some((dir) => overlaps(dir, project))) return refuse("overlaps a protected folder");

  const own = writeRootsOf(snapshot.assistants[assistantId]);
  if (own === null) return refuse("the assistant's write folders cannot be read");
  if (own.map(real).some((root) => overlaps(root, project))) return refuse("the assistant may write there");
  const settings = path.join(project, ".claude");
  for (const assistant of Object.values(snapshot.assistants)) {
    const roots = writeRootsOf(assistant)?.map(real);
    if (roots === undefined || roots.some((root) => overlaps(root, leads))) return refuse("an assistant may write into the leads folder");
    // Another assistant could plant hooks or instructions that the session would load.
    if (roots.some((root) => isWithin(root, project) || overlaps(root, settings))) return refuse("an assistant may write the project's settings or instructions");
  }

  const registered = deps.projects().find((p) => !p.synthesized && p.path !== "" && path.relative(real(p.path), project) === "");
  if (registered === undefined) return refuse("not a registered project");
  const trust = deps.folderTrust(project);
  if (!trust.trusted) return { ok: false, error: "folder_untrusted", detail: trust.reason };
  return { ok: true, folder: project, projectId: registered.id };
}
