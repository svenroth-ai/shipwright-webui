import { describe, it, expect } from 'vitest';
import { render } from '@testing-library/react';
import { RouteFallback } from './RouteFallback';
import fs from 'node:fs';
import path from 'node:path';

describe('RouteFallback', () => {
  // @covers FR-01.38
  it('is a static flex-1 min-h-0 block: no animation, no overflow, no colour', () => {
    const { container } = render(<RouteFallback />);
    const el = container.firstElementChild as HTMLElement;
    const cls = el.className.split(/\s+/);
    expect(cls).toContain('flex-1');
    expect(cls).toContain('min-h-0');
    for (const c of cls) {
      expect(c).not.toMatch(/animate|transition|motion|spin|pulse|overflow|bg-|shadow/);
    }
    expect(el.children.length).toBe(0);
    expect(el.getAttribute('style')).toBeNull();
  });

  // @covers FR-01.38
  it('source carries no animation or overflow vocabulary', () => {
    const src = fs.readFileSync(path.resolve(__dirname, 'RouteFallback.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(src).not.toMatch(/animate|animation|transition|keyframes|overflow|spinner|useReducedMotion/i);
  });
});
