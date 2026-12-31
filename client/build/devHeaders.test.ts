/** The dev server sends the same page headers as the built server (text check: vite cannot load its config under jsdom). */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';

describe('the dev server', () => {
  // @covers FR-01.38
  it('sends the content policy and turns DNS prefetch off', () => {
    const config = fs.readFileSync(path.resolve(__dirname, '../vite.config.ts'), 'utf8');
    expect(config).toContain("headers: { 'Content-Security-Policy': APP_CSP, [DNS_PREFETCH_HEADER]: DNS_PREFETCH_OFF },");
  });
});
