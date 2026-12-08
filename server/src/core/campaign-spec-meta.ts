/*
 * campaign-spec-meta.ts — what a step's sub-iterate spec FILE says about it.
 * Split out of `campaign-store.ts` (300-line rule).
 */

import { existsSync, readFileSync, realpathSync } from "node:fs";
import path from "node:path";

import { isWithin } from "./campaign-paths.js";
import { parseSpecFrontmatter } from "./campaign-parse.js";

/**
 * True when a derived spec path holds a double-quote or any C0 control char.
 * Such a path would break out of the double-quoted launch command, so we
 * null it out rather than hand the operator a malformed string. Spaces and
 * hyphens are fine — slugs are full of hyphens and the command quotes the path.
 */
function hasUnsafeChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 0x20 || code === 0x22) return true; // C0 control or '"'
  }
  return false;
}

/**
 * Derive a step's `{ specPath, planFirst }` from its sub-iterate spec file in
 * ONE existence + symlink-containment guard (external review HIGH #6/#7):
 *   - specPath: project-root-relative POSIX path, or null when the file is
 *     missing / escapes the root / holds shell-hostile chars.
 *   - planFirst: the forward-compat plan-first/risk frontmatter marker (false
 *     for every campaign today — the producer writes none).
 * Tolerant: any miss / escape / torn read → `{ specPath:null, planFirst:false }`.
 */
export function deriveSpecMeta(
  projectRoot: string,
  campaignDir: string,
  id: string,
  slug: string,
): { specPath: string | null; planFirst: boolean } {
  const miss = { specPath: null, planFirst: false };
  if (!slug) return miss; // can't form the `<id>-<slug>.md` filename
  const specFile = path.join(campaignDir, "sub-iterates", `${id}-${slug}.md`);
  if (!existsSync(specFile)) return miss;
  let planFirst = false;
  try {
    if (!isWithin(projectRoot, realpathSync(specFile))) return miss;
    planFirst = parseSpecFrontmatter(readFileSync(specFile, "utf-8")).planFirst;
  } catch {
    return miss;
  }
  const rel = path.relative(projectRoot, specFile);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return { specPath: null, planFirst };
  const posix = rel.split(path.sep).join("/");
  if (hasUnsafeChar(posix)) return { specPath: null, planFirst };
  return { specPath: posix, planFirst };
}
