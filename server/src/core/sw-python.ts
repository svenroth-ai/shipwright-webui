/*
 * sw-python.ts — the Python that runs `sw` and the guard of a step: an absolute path outside every project folder and
 * working copy. Windows looks in a child's working folder before PATH, so a bare name there would start whatever
 * `python.exe` the folder holds.
 */
import { lstatSync, realpathSync, statSync } from "node:fs";
import path from "node:path";

/** Every Python on an absolute PATH entry, in PATH order; Windows' empty app aliases come last. */
export function pythonsOnPath(env: NodeJS.ProcessEnv = process.env): string[] {
  const windows = process.platform === "win32";
  const found: string[] = [];
  const aliases: string[] = [];
  for (const entry of (env.PATH ?? env.Path ?? "").split(path.delimiter)) {
    const dir = entry.replace(/^"(.*)"$/, "$1");
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, windows ? "python.exe" : "python3");
    let stat;
    try {
      stat = statSync(file);
    } catch {
      try { stat = lstatSync(file); } catch { continue; }
    }
    if (stat.isDirectory()) continue;
    (windows && stat.size === 0 ? aliases : found).push(file);
  }
  return [...found, ...aliases];
}

function real(p: string): string {
  let out: string;
  try { out = realpathSync.native(p); } catch { out = path.resolve(p); }
  return process.platform === "win32" ? out.toLowerCase() : out;
}

export function isInside(file: string, folder: string): boolean {
  const rel = path.relative(real(folder), real(file));
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

export class SwPython {
  private candidates: string[] | null = null;
  private projects: () => string[] = () => [];

  /** At server start: looks PATH up once. `projects` are the folders of the projects, read at each use. */
  configure(projects: () => string[], env: NodeJS.ProcessEnv = process.env): void {
    this.projects = projects;
    this.candidates = pythonsOnPath(env);
  }

  /** The Python to start for work in `folder`, or null: none lies outside every project and that folder. */
  path(folder: string): string | null {
    this.candidates ??= pythonsOnPath();
    const outside = [...this.projects().filter(Boolean), folder];
    // A link is judged where it lies and where it leads.
    const lies = (file: string, root: string): boolean => isInside(path.join(real(path.dirname(file)), path.basename(file)), root) || isInside(file, root);
    return this.candidates.find((file) => !outside.some((root) => lies(file, root))) ?? null;
  }
}

export const swPython = new SwPython();
export const NO_PYTHON = "Python was not found outside the project folders.";
