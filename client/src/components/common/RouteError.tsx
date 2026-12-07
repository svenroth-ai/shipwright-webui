/*
 * RouteError — what a screen shows when its code could not be loaded or it
 * threw while rendering (FR-01.38). Rendered by react-router inside the shell,
 * so the navigation stays visible. The wording tells the two cases apart; the
 * error message sits in a collapsed <details> for whoever needs to report it.
 */
import { useRouteError } from 'react-router-dom';
import { isChunkLoadError } from '../../lib/lazyPage';

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return '';
}

export function RouteError() {
  const error = useRouteError();
  const detail = messageOf(error);
  return (
    <div
      className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 p-6 text-center"
      role="alert"
      data-testid="route-error"
    >
      <p>
        {isChunkLoadError(error)
          ? 'This screen could not be loaded. Reload to try again.'
          : 'This screen ran into an error. Reload to try again.'}
      </p>
      {detail && (
        <details className="max-w-full text-sm text-[var(--muted)]" data-testid="route-error-detail">
          <summary className="cursor-pointer">Details</summary>
          <p className="mt-2 break-words">{detail}</p>
        </details>
      )}
      <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
        Reload
      </button>
    </div>
  );
}
