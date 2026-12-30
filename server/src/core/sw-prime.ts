/*
 * The first status and document reads of a Shipwright 2.0 project are started
 * before anyone opens a page: when the server starts and when a project is saved
 * as 2.0. Leaving 2.0 drops what was kept for the project.
 */
import { isSwProject, type SwProject } from "./sw-board.js";
import { hasSwEntry } from "./shipwright-version.js";
import { getSharedSwDocuments } from "./sw-documents.js";
import { removeOldSwStatusFolder } from "./sw-kept-store.js";
import { getSharedSwStatusReader, type SwStatusPrimer } from "./sw-status-reader.js";

export interface SwPrimeProjects {
  getAll(): SwProject[];
  getById(id: string): SwProject | undefined;
}

/** Status and documents together. */
export function combineSwPrimers(status: SwStatusPrimer, documents: SwStatusPrimer): SwStatusPrimer {
  return {
    prime(projectPath, wanted) {
      status.prime(projectPath, wanted);
      documents.prime(projectPath, wanted);
    },
    forget(projectPath) {
      status.forget(projectPath);
      documents.forget(projectPath);
    },
  };
}

export const getSharedSwPrimer = (): SwStatusPrimer =>
  combineSwPrimers(getSharedSwStatusReader(), getSharedSwDocuments());

export function primeSwStatus(
  projects: SwPrimeProjects,
  project: SwProject,
  primer: SwStatusPrimer = getSharedSwPrimer(),
): void {
  if (!isSwProject(project) || !hasSwEntry(project.path)) return;
  // A queued read is dropped when the project was removed, moved or set back to 1.0.
  primer.prime(project.path, () => {
    const now = projects.getById(project.id);
    return !!now && isSwProject(now) && now.path === project.path;
  });
}

/** Once at server start. */
export function startSw(projects: SwPrimeProjects): void {
  void removeOldSwStatusFolder();
  primeAllSwStatus(projects);
}

export function primeAllSwStatus(projects: SwPrimeProjects, primer?: SwStatusPrimer): void {
  for (const project of projects.getAll()) primeSwStatus(projects, project, primer);
}
