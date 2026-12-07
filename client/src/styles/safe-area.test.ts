/*
 * FR-01.38 — nothing under the notch. env() cannot be forced in a browser test,
 * and the widest dialogs need data to open, so both are fenced at the source.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const SRC = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function components(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const p = path.join(dir, entry);
    if (statSync(p).isDirectory()) components(p, out);
    else if (entry.endsWith('.tsx') && !entry.endsWith('.test.tsx')) out.push(p);
  }
  return out;
}

/** The phone nav drawer: MainLayout is covered by safe-area.css instead. */
const COVERED_IN_CSS = ['MainLayout.tsx'];

// @covers FR-01.38
describe('FR-01.38 — safe areas', () => {
  it('the safe-area tokens are read from env(), the source tests override', () => {
    const css = readFileSync(path.join(SRC, 'styles/safe-area.css'), 'utf8');
    for (const [token, side] of [['t', 'top'], ['r', 'right'], ['b', 'bottom'], ['l', 'left']]) {
      expect(css).toContain(`--safe-${token}: env(safe-area-inset-${side}, 0px);`);
    }
  });

  it('every viewport-relative dialog width is capped by --safe-w', () => {
    const bad: string[] = [];
    for (const file of components(SRC)) {
      if (COVERED_IN_CSS.includes(path.basename(file))) continue;
      const text = readFileSync(file, 'utf8');
      if (!text.includes('Dialog.Content')) continue;
      for (const m of text.matchAll(/(?<![\w-])(?:max-)?w-\[[^\]\s]*\b[89]\dvw[^\]\s]*\]/g)) {
        if (!m[0].includes('var(--safe-w)')) bad.push(`${path.relative(SRC, file)}: ${m[0]}`);
      }
    }
    expect(bad, bad.join(', ')).toEqual([]);
  });
});
