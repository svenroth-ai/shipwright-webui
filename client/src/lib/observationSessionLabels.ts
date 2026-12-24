/** Describe a scoped catalogue row without guessing why a client title is unavailable. */
export function observationSessionLabel(project: string, client: string, id: string, title?: string) {
  return title
    ? { heading: title, unavailable: undefined }
    : { heading: `${project} · ${client}`, unavailable: `Title unavailable · ${id.slice(-8)}` };
}

export const OBSERVATION_TITLE_HELP =
  "Sessions are filtered by allowed folders. Titles appear when the client supplies one and it is in scope.";
