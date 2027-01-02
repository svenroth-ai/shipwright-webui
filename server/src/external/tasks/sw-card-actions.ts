/*
 * external/tasks/sw-card-actions.ts — what the menu of a Shipwright 2.0 board
 * card offers: "Resume" and "Stop run", judged as on the task page
 * (core/sw-continue.ts) from the status behind the card. A change that is being
 * written to offers no Resume, and a stop that is already requested no Stop.
 */
import { getConfig } from "../../config.js";
import { isSwProject, readSwSnapshot, type SwProject, type SwTaskCard } from "../../core/sw-board.js";
import { swBusy, swBusyKey } from "../../core/sw-busy.js";
import type { SwChangeDetail } from "../../core/sw-change-reader.js";
import { swOfferedActions } from "../../core/sw-continue.js";
import { swNewestRun, swRunFolder } from "../../core/sw-last-run.js";
import type { SwStatusReader } from "../../core/sw-status-reader.js";
import { sharedSwStopRequests, type SwStopRequests } from "../../core/sw-stop.js";

export interface SwCardActionDeps {
  stops?: Pick<SwStopRequests, "read">;
  busy?: ReadonlySet<string>;
  dataDir?: string;
}

export function withSwCardActions<T extends SwTaskCard>(
  projects: SwProject[],
  cards: T[],
  reader: SwStatusReader,
  deps: SwCardActionDeps = {},
): Array<T & { swResume?: boolean; swStop?: boolean; swStopId?: string }> {
  const offered = new Map<string, ReturnType<typeof swOfferedActions>>();
  for (const project of projects.filter(isSwProject)) {
    try {
      for (const listed of readSwSnapshot(project, reader, undefined, true).status?.changes ?? []) {
        const change = listed as unknown as SwChangeDetail;
        const actions = swOfferedActions(change);
        if (swBusy.has(swBusyKey(project.path, change.id)) || deps.busy?.has(swBusyKey(project.path, change.id))) {
          actions.swResume = false;
        }
        if (actions.swStop) {
          const runs = swRunFolder(deps.dataDir ?? getConfig().registryDir, project.id, change.id);
          if ((deps.stops ?? sharedSwStopRequests).read(project.path, change, swNewestRun(runs))) actions.swStop = false;
        }
        offered.set(`sw:${project.id}:${change.id}`, actions);
      }
    } catch {
      // A project that cannot be read offers no action; its card says why (swCardsFor).
    }
  }
  return cards.map((card) => ({ ...card, ...offered.get(card.taskId) }));
}
