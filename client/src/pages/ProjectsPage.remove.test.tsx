/*
 * ProjectsPage — removing a project (the app's own dialog, FR-01.38).
 * Split from ProjectsPage.test.tsx.
 */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { http, HttpResponse } from 'msw';
import { server } from '../test/mocks/server';
import ProjectsPage from './ProjectsPage';

beforeEach(() => {
  vi.stubGlobal('EventSource', vi.fn().mockImplementation(() => ({
    onopen: null, onerror: null, onmessage: null, close: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  })));
});

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ProjectsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ProjectsPage — remove a project', () => {
  // -------------------------------------------------------------------------
  // iterate-2026-07-06-project-delete-cascades-tasks — the confirm must warn
  // how many tasks the cascade removes (and stay silent when there are none).
  // Since FR-01.38 the question is a dialog of the app, not window.confirm.
  // -------------------------------------------------------------------------

  // @covers FR-01.38
  it('delete confirm warns how many tasks will be removed when the project has tasks', async () => {
    server.use(
      http.get('/api/external/tasks', () =>
        HttpResponse.json({
          tasks: [
            { taskId: 't1', projectId: 'proj-1' },
            { taskId: 't2', projectId: 'proj-1' },
          ],
        }),
      ),
    );
    renderPage();
    await waitFor(() => {
      expect(
        screen.getByTestId('projects-card-proj-1-tasks'),
      ).toHaveTextContent('2 tasks');
    });
    await userEvent.click(screen.getByTestId('projects-delete-proj-1'));
    const dialog = await screen.findByTestId('project-remove-dialog');
    expect(dialog).toHaveTextContent('2 tasks belonging to this project will also be removed');
    expect(dialog).toHaveTextContent('Project files on disk (and Claude transcripts) are NOT deleted.');
  });

  // @covers FR-01.38
  it('delete confirm omits the task warning when the project has no tasks', async () => {
    renderPage();
    await waitFor(() => {
      expect(screen.getByTestId('projects-delete-proj-1')).toBeInTheDocument();
    });
    await userEvent.click(screen.getByTestId('projects-delete-proj-1'));
    expect(await screen.findByTestId('project-remove-dialog')).toBeInTheDocument();
    expect(screen.queryByTestId('project-remove-tasks')).toBeNull();
  });

  // @covers FR-01.38
  it('removes nothing on Cancel and sends one delete on a double click of Remove', async () => {
    const deleted: string[] = [];
    server.use(
      http.delete('/api/projects/:id', ({ params }) => {
        deleted.push(String(params.id));
        return HttpResponse.json({ success: true });
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByTestId('projects-delete-proj-1'));
    await userEvent.click(await screen.findByTestId('project-remove-cancel'));
    expect(screen.queryByTestId('project-remove-dialog')).toBeNull();
    expect(deleted).toEqual([]);

    await userEvent.click(screen.getByTestId('projects-delete-proj-1'));
    await userEvent.dblClick(await screen.findByTestId('project-remove-confirm'));
    await waitFor(() => expect(screen.queryByTestId('project-remove-dialog')).toBeNull());
    expect(deleted).toEqual(['proj-1']);
  });

  // @covers FR-01.38
  it('a slow delete stays "Removing" when reopened and does not block another project', async () => {
    const deleted: string[] = [];
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    const project = (id: string, name: string) => ({
      id, name, path: `/tmp/${id}`, profile: 'custom', status: 'active',
      lastActive: '2026-04-10T10:00:00Z', createdAt: '2026-04-01T00:00:00Z',
    });
    server.use(
      http.get('/api/projects', () => HttpResponse.json({ data: [project('proj-1', 'First'), project('proj-2', 'Second')] })),
      http.delete('/api/projects/:id', async ({ params }) => {
        deleted.push(String(params.id));
        if (params.id === 'proj-1') {
          await held;
          return HttpResponse.json({ error: 'disk busy' }, { status: 500 });
        }
        await new Promise<void>(() => {});
        return HttpResponse.json({ success: true });
      }),
    );
    renderPage();
    await userEvent.click(await screen.findByTestId('projects-delete-proj-1'));
    await userEvent.click(await screen.findByTestId('project-remove-confirm'));
    await userEvent.click(screen.getByTestId('project-remove-cancel'));
    await userEvent.click(screen.getByTestId('projects-delete-proj-1'));
    expect(await screen.findByTestId('project-remove-confirm')).toBeDisabled();
    await userEvent.click(screen.getByTestId('project-remove-cancel'));

    await userEvent.click(screen.getByTestId('projects-delete-proj-2'));
    await userEvent.click(await screen.findByTestId('project-remove-confirm'));
    expect(deleted).toEqual(['proj-1', 'proj-2']);

    // The first one fails now: the open dialog of the second is left alone, and
    // the failure is there when the first is opened again.
    release();
    await userEvent.click(screen.getByTestId('project-remove-cancel'));
    await userEvent.click(screen.getByTestId('projects-delete-proj-1'));
    expect(await screen.findByTestId('project-remove-error')).toHaveTextContent('Remove failed');
    expect(screen.getByTestId('project-remove-confirm')).toBeEnabled();
  });
});
