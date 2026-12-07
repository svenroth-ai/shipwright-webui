import { describe, it, expect } from 'vitest';
import { router } from './router';
import { getNavDestinations } from './lib/navDestinations';

interface R {
  path?: string;
  index?: boolean;
  handle?: unknown;
  errorElement?: unknown;
  children?: R[];
}
const root = (router.routes as R[]).find((r) => r.path === '/')!;

describe('router (lazy screens)', () => {
  // @covers FR-01.38
  it('keeps the palette list and its order unchanged', () => {
    expect(getNavDestinations().map((d) => [d.label, d.path])).toEqual([
      ['Task Board', '/'],
      ['Projects', '/projects'],
      ['Inbox', '/inbox'],
      ['Triage', '/triage'],
      ['Org', '/org'],
      ['Settings', '/settings'],
      ['Diagnostics', '/diagnostics'],
    ]);
  });

  // @covers FR-01.38
  it('every shell child carries an error element so the navigation survives a failed screen', () => {
    expect(root.children!.length).toBeGreaterThan(10);
    for (const child of root.children!) expect(child.errorElement, child.path ?? 'index').toBeTruthy();
  });

  // @covers FR-01.38
  it('/preview has its own error element', () => {
    const preview = (router.routes as R[]).find((r) => r.path === '/preview')!;
    expect(preview.errorElement).toBeTruthy();
  });

  // @covers FR-01.38
  it('still exposes every previous path', () => {
    const paths = root.children!.map((c) => (c.index ? '' : c.path));
    for (const p of ['', 'first-contact', 'wizard', 'wizard/:door', 'tasks/:taskId', 'projects', 'projects/:projectId/log', 'inbox', 'triage', 'org', 'org/new-lead', 'org/inventory', 'org/assistants/:assistantId', 'settings', 'diagnostics']) {
      expect(paths).toContain(p);
    }
  });
});
