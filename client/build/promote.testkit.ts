/** Fixtures shared by the promoteDist tests (FR-01.38). Not a test file itself. */
import fs from 'node:fs';
import path from 'node:path';

export type Tree = Record<string, string>;

export function put(root: string, files: Tree) {
  for (const [rel, data] of Object.entries(files)) {
    const p = path.join(root, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, data);
  }
}

export function snapshot(root: string, at = ''): Tree {
  const out: Tree = {};
  if (!fs.existsSync(path.join(root, at))) return out;
  for (const e of fs.readdirSync(path.join(root, at), { withFileTypes: true })) {
    const rel = at ? `${at}/${e.name}` : e.name;
    if (e.isDirectory()) Object.assign(out, snapshot(root, rel));
    else out[rel] = fs.readFileSync(path.join(root, rel), 'utf8');
  }
  return out;
}

// A shell "references" the assets named after the colon; siblings stand in for the compressed shell.
export const OLD: Tree = {
  'index.html': 'shell:assets/app-OLD.js',
  'index.html.br': 'shell:assets/app-OLD.js',
  'index.html.gz': 'shell:assets/app-OLD.js',
  'assets/app-OLD.js': 'old app',
  'assets/app-OLD.js.br': 'old app br',
  'assets/vendor-SAME.js': 'vendor',
  'manifest.json': 'old manifest',
  'manifest.json.br': 'old manifest br',
  'backdrops/gone.png': 'gone',
  '.delivery.json': 'old marker',
};
export const NEW: Tree = {
  'index.html': 'shell:assets/app-NEW.js',
  'index.html.br': 'shell:assets/app-NEW.js',
  'index.html.gz': 'shell:assets/app-NEW.js',
  'assets/app-NEW.js': 'new app',
  'assets/app-NEW.js.br': 'new app br',
  'assets/vendor-SAME.js': 'vendor',
  'manifest.json': 'new manifest',
  '.delivery.json': 'new marker',
};

export const fast = { delays: [0, 0], log: () => {} };

/** Real fs, with a hook that can refuse an operation or look at the folder after it. Paths are relative to `base`. */
export function opsWith(
  base: string,
  hooks: { refuse?: (from: string, to: string) => boolean; after?: () => void },
) {
  const eperm = () => Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
  const rel = (p: string) => path.relative(base, p).split(path.sep).join('/');
  return {
    ...fs.promises,
    rename: async (from: string, to: string) => {
      if (hooks.refuse?.(rel(from), rel(to))) throw eperm();
      await fs.promises.rename(from, to);
      hooks.after?.();
    },
    rm: async (p: string, o?: fs.RmOptions) => {
      if (hooks.refuse?.(rel(p), '')) throw eperm();
      await fs.promises.rm(p, o);
      hooks.after?.();
    },
    rmdir: async (p: string) => {
      if (hooks.refuse?.(rel(p), '')) throw eperm();
      await fs.promises.rmdir(p);
      hooks.after?.();
    },
  };
}

/** What the server sends for `/`: br, then gzip, then the plain file; every referenced file must exist. */
export function startPageProblems(dist: string): string[] {
  const problems: string[] = [];
  for (const accepted of [['.br', '.gz'], ['.gz'], []]) {
    const name = [...accepted, ''].map((s) => `index.html${s}`).find((n) => fs.existsSync(path.join(dist, n)));
    if (!name) {
      problems.push(`no start page for ${accepted.join(',') || 'identity'}`);
      continue;
    }
    const ref = fs.readFileSync(path.join(dist, name), 'utf8').split(':')[1]!;
    if (!fs.existsSync(path.join(dist, ref))) problems.push(`${name} names missing ${ref}`);
  }
  return problems;
}
