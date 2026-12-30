/*
 * The first status read of a Shipwright 2.0 project is started before anyone
 * opens its board: when the server starts and when a project is saved as 2.0.
 */
import { isSwProject, type SwProject } from "./sw-board.js";
import { hasSwEntry } from "./shipwright-version.js";
import { getSharedSwStatusReader, type SwStatusPrimer } from "./sw-status-reader.js";

export interface SwPrimeProjects {
  getAll(): SwProject[];
  getById(id: string): SwProject | undefined;
}

export function primeSwStatus(
  projects: SwPrimeProjects,
  project: SwProject,
  primer: SwStatusPrimer = getSharedSwStatusReader(),
): void {
  if (!isSwProject(project) || !hasSwEntry(project.path)) return;
  // A queued read is dropped when the project was removed, moved or set back to 1.0.
  primer.prime(project.path, () => {
    const now = projects.getById(project.id);
    return !!now && isSwProject(now) && now.path === project.path;
  });
}

export function primeAllSwStatus(projects: SwPrimeProjects, primer?: SwStatusPrimer): void {
  for (const project of projects.getAll()) primeSwStatus(projects, project, primer);
}
