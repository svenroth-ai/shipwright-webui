import type { settingsContext } from "../core/creator-settings.js";
import { organizationCreatorInput } from "./organization-creator-input.js";
import type { TeamPlan } from "../core/creator-team-contract.js";
import { sharedRelative } from "../core/leadwright-home-paths.js";
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync } from "node:fs";
import path from "node:path";
import { UNASSIGNED_PROJECT_ID, type ExternalTask } from "../core/sdk-sessions-store.js";
import type { ChatManager } from "./chat-manager.js";
import type { ChatDeps } from "./chat-deps.js";

const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export interface CreatorWorkspace { id: string; directory: string; draft: "draft.json" }

export function creatorWorkspace(raw: unknown): CreatorWorkspace | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { id, directory, draft } = raw as Record<string, unknown>;
  return typeof id === "string" && UUID.test(id) && typeof directory === "string" &&
    path.isAbsolute(directory) && directory.length <= 4096 && !directory.includes("\0") && draft === "draft.json"
    ? { id, directory, draft } : null;
}

function samePath(a: string, b: string): boolean {
  return path.relative(a, b) === "";
}

/** Only the exact CLI-owned authoring directory in this organisation can be bound. */
export function authoringDirectory(leadsRoot: string, workspace: CreatorWorkspace): string | null {
  try {
    let dir = realpathSync(leadsRoot);
    for (const component of [sharedRelative(leadsRoot, ".skill-creator"), "workspaces", workspace.id]) {
      dir = path.join(dir, component);
      const stat = lstatSync(dir);
      if (!stat.isDirectory() || stat.isSymbolicLink() || !samePath(realpathSync(dir), dir)) return null;
    }
    return samePath(dir, workspace.directory) ? dir : null;
  } catch {
    return null;
  }
}

export const creatorTaskId = (workspace: CreatorWorkspace) => "creator-" + workspace.id;

/** One active operator workspace, no persisted Board task and no ability to attach by an arbitrary path. */
export class CreatorWorkspaceTasks {
  private readonly current = new Map<string, CreatorWorkspace>();
  private readonly organization = new Map<string,TeamPlan|undefined>();
  private readonly settings = new Map<string,Awaited<ReturnType<typeof settingsContext>>>();

  constructor(private readonly leadsRoot: string) {}

  bind(workspace: CreatorWorkspace, organization=false, team?:TeamPlan): ExternalTask | undefined {
    if (!authoringDirectory(this.leadsRoot, workspace)) return;
    if (!this.current.has(workspace.id) && this.current.size >= 64) return;
    if(this.current.has(workspace.id)&&this.organization.has(workspace.id)!==organization)return;
    this.current.set(workspace.id, workspace);
    if(organization)this.organization.set(workspace.id,team);
    return this.get(creatorTaskId(workspace));
  }

  get(id: string): ExternalTask | undefined {
    const workspace = this.current.get(id.startsWith("creator-") ? id.slice(8) : "");
    if (!workspace || id !== creatorTaskId(workspace)) return;
    const cwd = authoringDirectory(this.leadsRoot, workspace);
    if (!cwd) return;
    return {
      taskId: id, sessionUuid: workspace.id, cwd, pluginDirs: [], state: "draft", title: "Skill creator",
      projectId: UNASSIGNED_PROJECT_ID, runtime: "claude", createdAt: new Date(0).toISOString(),
      inbox: { pendingToolUseIds: [], dismissedToolUseIds: [], lastProcessedByteOffset: 0 },
    };
  }

  isOrganization(id:string):boolean { return id.startsWith("creator-")&&this.organization.has(id.slice(8)); }

  updateTeam(id:string,team:TeamPlan|undefined):void { if(this.isOrganization(id))this.organization.set(id.slice(8),team); }

  updateSettings(id:string,settings:Awaited<ReturnType<typeof settingsContext>>|undefined):void {
    if(!this.isOrganization(id))return;
    const key=id.slice(8);
    if(settings)this.settings.set(key,settings);else this.settings.delete(key);
  }
  organizationInput(id:string,text:string):string|undefined { return this.isOrganization(id)?organizationCreatorInput(this.leadsRoot,this.organization.get(id.slice(8)),text,this.settings.get(id.slice(8))):undefined; }

  forget(id: string): void {
    if (id.startsWith("creator-")) { this.current.delete(id.slice(8)); this.organization.delete(id.slice(8)); this.settings.delete(id.slice(8)); }
  }
}

export interface CreatorChatRuntime {
  manager: ChatManager;
  tasks: CreatorWorkspaceTasks;
  deps: ChatDeps;
}
let runtime: CreatorChatRuntime | undefined;
export function installCreatorChatRuntime(value: CreatorChatRuntime | undefined): void { runtime = value; }
export function creatorChatRuntime(): CreatorChatRuntime | undefined { return runtime; }

/** Optional model-authored display data only. A changed or linked file is ignored. */
export function creatorSummaryFile(directory: string, limit = 32768): unknown {
  const file = path.join(directory, "summary.json");
  let fd: number | undefined;
  try {
    // Open first, then validate the actual file and its current directory name before reading.
    fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const opened = fstatSync(fd);
    if (!opened.isFile() || opened.nlink !== 1 || opened.size > limit) return null;
    const named = lstatSync(file);
    if (!named.isFile() || named.isSymbolicLink() || named.nlink !== 1 ||
        named.dev !== opened.dev || named.ino !== opened.ino || named.size !== opened.size) return null;
    if (!samePath(realpathSync(directory), directory) || lstatSync(directory).isSymbolicLink()) return null;
    const bytes = Buffer.alloc(opened.size);
    if (readSync(fd, bytes, 0, bytes.length, 0) !== bytes.length) return null;
    const after = fstatSync(fd);
    if (after.size !== opened.size || after.mtimeMs !== opened.mtimeMs) return null;
    return JSON.parse(bytes.toString("utf8"));
  } catch { return null; }
  finally { if (fd !== undefined) closeSync(fd); }
}
