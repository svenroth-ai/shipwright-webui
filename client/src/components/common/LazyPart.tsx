/*
 * LazyPart — Suspense + error boundary for a part of a screen whose code loads
 * on demand (FR-01.38): a dialog, a viewer, a wizard. NOT a route page and NOT
 * `lazyPage`: a failed part never reloads the tab, it falls to this boundary's
 * error state (a small inline message, the rest of the screen keeps working).
 * `fallback` defaults to nothing so no placeholder flashes or shifts layout.
 */
import { Component, Suspense, lazy, type ComponentType, type LazyExoticComponent, type ReactNode } from 'react';

/** `React.lazy` for a NAMED export, keeping that export's prop types: `lazyNamed(() => import('./X'), 'X')`. */
export function lazyNamed<M extends Record<K, ComponentType<any>>, K extends keyof M>( // eslint-disable-line @typescript-eslint/no-explicit-any
  importer: () => Promise<M>,
  name: K,
): LazyExoticComponent<M[K]> {
  return lazy(async () => ({ default: (await importer())[name] }));
}

interface State {
  failed: boolean;
}

class PartBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State {
    return { failed: true };
  }
  render() {
    if (this.state.failed) {
      return (
        <p role="alert" data-testid="lazy-part-error" className="text-sm text-[var(--muted)]">
          This part could not be loaded. Reload the page to try again.
        </p>
      );
    }
    return this.props.children;
  }
}

export function LazyPart({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return (
    <PartBoundary>
      <Suspense fallback={fallback}>{children}</Suspense>
    </PartBoundary>
  );
}
