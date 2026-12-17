/*
 * useHideIgnored — per-project "Hide ignored entries" toggle for the
 * TaskDetail FolderTree (iterate 3 section 04, FR-03.33).
 *
 * Storage key pattern: `webui.tree.hideIgnored.<projectId>` (plan § 7 O6).
 * Default is **false** — ignored entries render muted by default. Toggle
 * state persists per project, so switching to another project restores
 * that project's preference independently.
 */

import { useCallback, useEffect, useState } from "react";

const KEY_PREFIX = "webui.tree.hideIgnored.";

function storageKey(projectId: string): string {
  return `${KEY_PREFIX}${projectId}`;
}

/** The stored choice: null = never chosen, true = hide, false = the user explicitly chose to show. */
function readStored(projectId: string): boolean | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(storageKey(projectId));
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    return typeof parsed === "boolean" ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Returns `[hide, setHide, explicitShow]`. `explicitShow` is true only after the
 * user switched "Show ignored entries" on (FR-01.19: that is the explicit
 * option a remote-served app needs before it lists gitignored entries; a
 * never-touched toggle is not an explicit choice).
 */
export function useHideIgnored(
  projectId: string,
): [boolean, (next: boolean) => void, boolean] {
  const [stored, setStored] = useState<boolean | null>(() => readStored(projectId));

  // When the projectId changes (user nav'd to a task under a different
  // project), re-read the per-project flag so we don't carry the previous
  // project's preference.
  useEffect(() => {
    setStored(readStored(projectId));
  }, [projectId]);

  const set = useCallback(
    (next: boolean) => {
      setStored(next);
      try {
        localStorage.setItem(storageKey(projectId), JSON.stringify(next));
      } catch {
        /* ignore quota / disabled */
      }
    },
    [projectId],
  );

  return [stored === true, set, stored === false];
}
