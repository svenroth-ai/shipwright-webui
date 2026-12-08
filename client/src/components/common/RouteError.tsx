/*
 * RouteError — what a screen shows when its code could not be loaded or it
 * threw while rendering (FR-01.38). It has two placements: on a page route it
 * sits inside the shell, so the navigation stays visible; on the root route it
 * replaces the whole shell (a crash of the shell itself, or an unknown address).
 * The wording tells the cases apart; the error message sits in a collapsed
 * <details> for whoever needs to report it.
 */
import { isRouteErrorResponse, Link, useRouteError } from 'react-router-dom';
import { isChunkLoadError } from '../../lib/lazyPage';

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string') return error;
  return '';
}

export function RouteError() {
  const error = useRouteError();
  const detail = messageOf(error);
  // The root boundary also receives unknown addresses: reloading those cannot help.
  const unknownAddress = isRouteErrorResponse(error) && error.status === 404;
  return (
    <div
      className="flex-1 min-h-0 flex flex-col items-center justify-center gap-4 p-6 text-center"
      role="alert"
      data-testid="route-error"
    >
      <p>
        {unknownAddress
          ? 'This page does not exist.'
          : isChunkLoadError(error)
            ? 'This screen could not be loaded. Reload to try again.'
            : 'This screen ran into an error. Reload to try again.'}
      </p>
      {detail && (
        <details className="max-w-full text-sm text-[var(--muted)]" data-testid="route-error-detail">
          <summary className="cursor-pointer pointer-coarse:min-h-11 pointer-coarse:py-3">Details</summary>
          <p className="mt-2 break-words">{detail}</p>
        </details>
      )}
      {unknownAddress ? (
        <Link to="/" className="btn-primary">
          Open the Task Board
        </Link>
      ) : (
        <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
          Reload
        </button>
      )}
    </div>
  );
}
