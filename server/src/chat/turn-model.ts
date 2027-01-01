/*
 * turn-model.ts — the name under which a Shipwright 2.0 step reports the model it runs (FR-01.86). The core bars
 * every reported model from reviewing the change and compares names exactly; its configuration names Claude models by
 * the client's alias ("sonnet", "opus"), while the client's start line names the full id.
 *
 * Only an identifier of a known form is renamed to its alias; anything else (a proxy's or a cloud provider's id, a
 * new family) is reported as the client said it. No text is searched for a family name.
 */
const FAMILIES = "opus|sonnet|haiku|fable";
/** The forms that name a Claude family for certain: the alias itself, or the full id with its version and date; each may carry the context-size suffix. */
const KNOWN = [
  new RegExp(`^(${FAMILIES})(?:\\[1m\\])?$`),
  new RegExp(`^claude-(${FAMILIES})-\\d{1,2}(?:-\\d{1,2})?(?:-\\d{8})?(?:\\[1m\\])?$`),
];

export function coreModelName(reported: unknown): string | undefined {
  if (typeof reported !== "string" || !reported.trim()) return undefined;
  for (const form of KNOWN) {
    const family = form.exec(reported)?.[1];
    if (family) return family;
  }
  return reported.slice(0, 200);
}
