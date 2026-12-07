/*
 * FR-01.38 — nothing white above the installed home-screen app.
 *
 * iOS / iPadOS paint the status bar of a home-screen web app in the page's own
 * colour; only a device shows that. What can be fenced here: the declarations
 * the system reads, and that every one of them names the title bar's colour.
 * Geometry (the strip above the title bar) is e2e/flows/114-top-bar.spec.ts.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const CLIENT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel: string) => readFileSync(path.join(CLIENT, rel), 'utf8');

const html = read('index.html');
const manifest = JSON.parse(read('public/manifest.json')) as Record<string, unknown>;
const titleBar = /--taupe:\s*(#[0-9a-f]{6})\s*;/i.exec(read('src/styles/weather-deck.css'))![1].toLowerCase();
const metas = (name: string) =>
  [...html.matchAll(new RegExp(`<meta\\s+name="${name}"\\s+content="([^"]*)"`, 'g'))].map((m) => m[1]);

// @covers FR-01.38
describe('FR-01.38 — top of the installed app', () => {
  it('declares the opaque default status bar, never the deprecated translucent one', () => {
    expect(metas('apple-mobile-web-app-status-bar-style')).toEqual(['default']);
  });

  it("names the title bar's colour in the theme colour and the web manifest", () => {
    expect(metas('theme-color')).toEqual([titleBar]);
    expect(manifest.theme_color).toBe(titleBar);
    expect(manifest.background_color).toBe(titleBar);
  });

  it("the strip above the title bar (the rail's token) is the same colour", () => {
    expect(read('src/styles/weather-deck.css').toLowerCase()).toContain(`--sidebar-bg: ${titleBar};`);
  });

  it('the shell reserves the top inset', () => {
    const css = read('src/styles/safe-area.css');
    expect(/\.app-shell\s*\{[^}]*padding-top:\s*var\(--safe-t\)/.test(css)).toBe(true);
  });

  it("the page behind the app is the title bar's colour on touch and when installed", () => {
    const css = read('src/styles/safe-area.css');
    const touch = css.slice(css.indexOf('@media (pointer: coarse)'));
    expect(touch).toMatch(/:root,\s*:root body\s*\{\s*background-color:\s*var\(--taupe\);/);
    expect(css.slice(0, css.indexOf('@media (pointer: coarse)'))).not.toMatch(/:root body\s*\{/);
    expect(touch).toContain('@media (pointer: coarse), (display-mode: standalone)');
    // an error screen outside the shell brings its own light ground
    expect(touch).toMatch(/body > #root > \[data-testid="route-error"\]\s*\{[^}]*background:\s*var\(--color-background\)/);
  });
});
