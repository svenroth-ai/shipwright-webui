/*
 * sw-python.ts — the Python that runs `sw` and the guard of a step: an absolute path outside every project folder and
 * working copy. Windows looks in a child's working folder before PATH, so a bare name there would start whatever
 * `python.exe` the folder holds.
 */
import { spawnSync } from "node:child_process";
import { accessSync, constants, existsSync, lstatSync, realpathSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** Windows then does not look in a child's working folder for a bare program name (`git` in a working copy). */
export const NO_CWD_LOOKUP = { NoDefaultCurrentDirectoryInExePath: "1" } as const;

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
      if (!windows) accessSync(file, constants.X_OK);
    } catch {
      if (!windows) continue;
      try { stat = lstatSync(file); } catch { continue; }
    }
    if (stat.isDirectory()) continue;
    (windows && stat.size === 0 ? aliases : found).push(file);
  }
  return [...found, ...aliases];
}

/**
 * The interpreter behind a candidate. A version manager's shim (pyenv, asdf, mise) picks one by the files of the working
 * folder, so it is asked once, from a neutral folder. Windows' candidates are executables already.
 */
export function interpreterOf(candidate: string): string | null {
  if (process.platform === "win32") return candidate;
  const asked = spawnSync(candidate, ["-I", "-c", "import sys; print(sys.executable)"], { cwd: os.tmpdir(), encoding: "utf8", timeout: 10_000 });
  const file = asked.status === 0 ? asked.stdout.trim() : "";
  return path.isAbsolute(file) && existsSync(file) ? file : null;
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

/** A file system root, the home folder or a folder holding it: the machine's own programs lie in there. */
function isBroad(root: string, home: string): boolean {
  const at = real(root);
  return path.dirname(at) === at || at === real(home) || isInside(home, root);
}

/** The first of `roots` the file lies in, judged where it lies and where it leads. */
function holder(file: string, roots: string[]): string | undefined {
  return roots.find((root) => isInside(path.join(real(path.dirname(file)), path.basename(file)), root) || isInside(file, root));
}

export class SwPython {
  private candidates: string[] | null = null;
  private projects: () => string[] = () => [];

  constructor(private readonly home: () => string = os.homedir) {}

  /** At server start: looks PATH up once. `projects` are the folders of the projects, read at each use. */
  configure(projects: () => string[], env: NodeJS.ProcessEnv = process.env, resolve: (candidate: string) => string | null = interpreterOf): void {
    this.projects = projects;
    this.candidates = this.lookUp(env, resolve);
  }

  private lookUp(env: NodeJS.ProcessEnv, resolve: (candidate: string) => string | null): string[] {
    const roots = this.roots();
    // A candidate inside a project is not even run.
    const found = pythonsOnPath(env).filter((file) => !holder(file, roots)).map(resolve);
    return [...new Set(found.filter((file): file is string => file !== null))];
  }

  private roots(folder?: string): string[] {
    const home = this.home();
    return [...this.projects(), folder].filter((root): root is string => Boolean(root) && !isBroad(root as string, home));
  }

  /** The Python to start for work in `folder`, or null: none lies outside every project and that folder. */
  path(folder: string): string | null {
    this.candidates ??= this.lookUp(process.env, interpreterOf);
    const roots = this.roots(folder);
    return this.candidates.find((file) => !holder(file, roots)) ?? null;
  }

  /** Why `path` answered null. */
  refusal(folder: string): string {
    const roots = this.roots(folder);
    for (const file of pythonsOnPath()) {
      const root = holder(file, roots);
      if (root) return `Python was not found outside the project folders: ${file} lies inside ${root}.`;
    }
    for (const file of this.candidates ?? []) {
      const root = holder(file, roots);
      if (root) return `Python was not found outside the project folders: ${file} lies inside ${root}.`;
    }
    return "Python was not found on PATH.";
  }
}

export const swPython = new SwPython();
