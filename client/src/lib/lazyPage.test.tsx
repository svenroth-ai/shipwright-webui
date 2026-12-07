import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Component, Suspense, type ReactNode } from 'react';
import { CHUNK_RELOAD_KEY, RELOAD_STALL_MS, SHELL_PROBE_TIMEOUT_MS, isChunkLoadError, lazyPage, loadPage, reloadOnce } from './lazyPage';

const reload = vi.fn();
const realLocation = window.location;

beforeEach(() => {
  sessionStorage.clear();
  reload.mockClear();
  Object.defineProperty(window, 'location', { configurable: true, value: { ...realLocation, reload } });
  stubProbe(htmlOk());
});
afterEach(() => {
  Object.defineProperty(window, 'location', { configurable: true, value: realLocation });
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const htmlOk = () => new Response(null, { status: 200, headers: { 'content-type': 'text/html; charset=UTF-8' } });
function stubProbe(answer: Response | Error | 'hang') {
  const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
    if (answer === 'hang') {
      return new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))),
      );
    }
    return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

describe('isChunkLoadError', () => {
  // @covers FR-01.38
  it('recognises the dynamic-import fetch failure of Chromium, Firefox and WebKit', () => {
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: http://x/a.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module: http://x/a.js'))).toBe(true);
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/a.css'))).toBe(true);
  });
  // @covers FR-01.38
  it('does not treat an error thrown while a module runs as a load failure', () => {
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false);
    expect(isChunkLoadError(new ReferenceError('boom is not defined'))).toBe(false);
    expect(isChunkLoadError('Failed to fetch dynamically imported module')).toBe(false);
    expect(isChunkLoadError(undefined)).toBe(false);
  });
});

describe('reloadOnce', () => {
  // @covers FR-01.38
  it('reloads once, then not again within 30 s (any screen), and again after the window', () => {
    expect(reloadOnce(1_000_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadOnce(1_000_000 + 29_999)).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reloadOnce(1_000_000 + 30_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
  // @covers FR-01.38
  it('never reloads when the cooldown cannot be stored', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(reloadOnce()).toBe(false);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('loadPage stall guard', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  // @covers FR-01.38
  it('after a reload was started, a cancelled reload ends in the original error after RELOAD_STALL_MS', async () => {
    vi.useFakeTimers();
    const err = new TypeError('Failed to fetch dynamically imported module: http://x/a.js');
    let settled = false;
    const p = loadPage(() => Promise.reject(err));
    p.catch(() => {}).finally(() => {
      settled = true;
    });
    const rejected = expect(p).rejects.toBe(err);
    await vi.advanceTimersByTimeAsync(RELOAD_STALL_MS - 1);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await rejected;
    expect(settled).toBe(true);
  });

  // @covers FR-01.38
  it('a failure inside the cooldown rejects at once, without waiting', async () => {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
    const err = new TypeError('Failed to fetch dynamically imported module: http://x/a.js');
    await expect(loadPage(() => Promise.reject(err))).rejects.toBe(err);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe('loadPage shell probe', () => {
  const err = new TypeError('Failed to fetch dynamically imported module: http://x/a.js');

  // @covers FR-01.38
  it('probes HEAD / without cache and reloads only when the answer is ok HTML', async () => {
    const fetchMock = stubProbe(htmlOk());
    vi.useFakeTimers();
    const p = loadPage(() => Promise.reject(err));
    p.catch(() => {});
    await vi.advanceTimersByTimeAsync(0);
    vi.useRealTimers();
    expect(fetchMock).toHaveBeenCalledWith('/', expect.objectContaining({ method: 'HEAD', cache: 'no-store' }));
    expect(reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).not.toBeNull();
  });

  const refusals: Array<[string, () => Response | Error | 'hang']> = [
    ['a 404 answer', () => new Response('{"error":"Not found"}', { status: 404, headers: { 'content-type': 'application/json' } })],
    ['a network error', () => new TypeError('Failed to fetch')],
    ['a timeout', () => 'hang'],
    ['an ok answer that is not HTML', () => new Response(null, { status: 200, headers: { 'content-type': 'application/json' } })],
  ];
  for (const [name, answer] of refusals) {
    // @covers FR-01.38
    it(`${name}: no reload, the error is thrown at once, the cooldown is not consumed`, async () => {
      stubProbe(answer());
      vi.useFakeTimers();
      try {
        const rejected = expect(loadPage(() => Promise.reject(err))).rejects.toBe(err);
        await vi.advanceTimersByTimeAsync(SHELL_PROBE_TIMEOUT_MS);
        await rejected;
      } finally {
        vi.useRealTimers();
      }
      expect(reload).not.toHaveBeenCalled();
      expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).toBeNull();
    });
  }
});

describe('lazyPage', () => {
  const chunkError = () => new TypeError('Failed to fetch dynamically imported module: http://x/a.js');

  function renderPage(importer: () => Promise<{ default: React.ComponentType }>) {
    const Page = lazyPage(importer);
    // React error boundary stand-in: surface a render-time throw as text
    class Boundary extends Component<
      { children: ReactNode },
      { err: string | null }
    > {
      state = { err: null as string | null };
      static getDerivedStateFromError(e: Error) {
        return { err: e.message };
      }
      render() {
        return this.state.err ? <p>error:{this.state.err}</p> : this.props.children;
      }
    }
    vi.spyOn(console, 'error').mockImplementation(() => {});
    return render(
      <Boundary>
        <Suspense fallback={<p>loading</p>}>
          <Page />
        </Suspense>
      </Boundary>,
    );
  }

  // @covers FR-01.38
  it('renders the page when the import succeeds, without reloading', async () => {
    renderPage(() => Promise.resolve({ default: () => <h1>Hello</h1> }));
    expect(await screen.findByText('Hello')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });

  // @covers FR-01.38
  it('a first chunk-load failure reloads the tab once and stays on the placeholder', async () => {
    renderPage(() => Promise.reject(chunkError()));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/^error:/)).toBeNull();
    expect(sessionStorage.getItem(CHUNK_RELOAD_KEY)).not.toBeNull();
  });

  // @covers FR-01.38
  it('a second chunk-load failure within 30 s shows the error and does not reload again', async () => {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
    renderPage(() => Promise.reject(chunkError()));
    expect(await screen.findByText(/^error:Failed to fetch/)).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });

  // @covers FR-01.38
  it('a failure after the 30 s window reloads again', async () => {
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now() - 31_000));
    renderPage(() => Promise.reject(chunkError()));
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
  });

  // @covers FR-01.38
  it('an error thrown by the screen module itself never reloads', async () => {
    renderPage(() => Promise.reject(new TypeError("Cannot read properties of undefined (reading 'x')")));
    expect(await screen.findByText(/^error:Cannot read/)).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });

  // @covers FR-01.38
  it('a failed non-route dynamic import (plain React.lazy) never reloads the tab', async () => {
    const { lazy } = await import('react');
    const Part = lazy(() => Promise.reject(chunkError()));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <Suspense fallback={<p>loading</p>}>
        <ErrorCatcher>
          <Part />
        </ErrorCatcher>
      </Suspense>,
    );
    expect(await screen.findByText('part failed')).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
  });
});


class ErrorCatcher extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? <p>part failed</p> : this.props.children;
  }
}
