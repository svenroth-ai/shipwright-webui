const sourceId = /^[SLH][1-9]\d{0,5}$/;
const findingId = /^F[1-9]\d{0,3}$/;
const digest = /^[a-f0-9]{64}$/;
const record = (value: unknown): value is Record<string, unknown> => !!value && typeof value === "object" && !Array.isArray(value);
const exact = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every(key => keys.includes(key));
const text = (value: unknown, limit: number): value is string => typeof value === "string" && value.trim().length > 0 && value.length <= limit && !/[\r\n]/.test(value);
const ids = (value: unknown, pattern: RegExp, max: number): value is string[] => Array.isArray(value) && value.length <= max &&
  value.every(id => typeof id === "string" && pattern.test(id)) && new Set(value).size === value.length;
const positive = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) > 0;

export function maintenanceReview(value: unknown) {
  if (!record(value) || !exact(value, ["reviewed","findings"]) || !ids(value.reviewed, sourceId, 4096) ||
      !Array.isArray(value.findings) || value.findings.length > 40) return null;
  const findings = [];
  for (const f of value.findings) {
    if (!record(f) || !exact(f, ["id","kind","title","recommendation","sources","authority","unresolved"]) ||
        typeof f.id !== "string" || !findingId.test(f.id) || !["overlap","conflict","superseded","automatic-check","other"].includes(String(f.kind)) ||
        !text(f.title,160) || !text(f.recommendation,600) || !ids(f.sources,sourceId,64) || !f.sources.length ||
        !ids(f.authority,sourceId,64) || !f.authority.every(id => (f.sources as string[]).includes(id)) || typeof f.unresolved !== "boolean") return null;
    findings.push({ id:f.id, kind:f.kind, title:f.title, recommendation:f.recommendation, sources:f.sources, authority:f.authority, unresolved:f.unresolved });
  }
  if (new Set(findings.map(f => f.id)).size !== findings.length) return null;
  return { reviewed:value.reviewed, findings };
}

export function maintenanceChoiceRequest(value: unknown, chosen: unknown) {
  const review = maintenanceReview(value);
  return review && ids(chosen,findingId,40) && chosen.length && chosen.every(id => review.findings.some(f => f.id === id && !f.unresolved && f.authority.length))
    ? { review, selected:chosen } : null;
}

export function maintenanceState(value: unknown) {
  if (!record(value) || !exact(value, ["sources","incomplete","digest","stale","choice"]) || typeof value.incomplete !== "boolean" ||
      typeof value.digest !== "string" || !digest.test(value.digest) || (value.stale !== undefined && value.stale !== true) ||
      !Array.isArray(value.sources) || value.sources.length > 4096) return null;
  const sources = [];
  for (const s of value.sources) {
    if (!record(s) || !exact(s, ["id","label","kind","excerpt"]) || typeof s.id !== "string" || !sourceId.test(s.id) ||
        !text(s.label,240) || typeof s.excerpt !== "string" || s.excerpt.length > 320 ||
        !["skill","approved","archived","shared","pending","rejected","unconfirmed","superseded"].includes(String(s.kind))) return null;
    sources.push({id:s.id,label:s.label,kind:s.kind,excerpt:s.excerpt});
  }
  if (new Set(sources.map(s => s.id)).size !== sources.length) return null;
  let choice;
  if (value.choice !== undefined) {
    if (!record(value.choice) || !exact(value.choice, ["token","revision","review","selected"]) ||
        typeof value.choice.token !== "string" || !digest.test(value.choice.token) || !positive(value.choice.revision)) return null;
    const checked = maintenanceChoiceRequest(value.choice.review, value.choice.selected);
    if (!checked) return null;
    const sourceSet = new Set(sources.map(s => s.id));
    const authorities = new Set(sources.filter(s => ["skill","approved","archived","shared"].includes(String(s.kind))).map(s => s.id));
    if (checked.review.reviewed.length !== sourceSet.size || !checked.review.reviewed.every(id => sourceSet.has(id)) ||
        checked.review.findings.some(f => !f.sources.every(id => sourceSet.has(id)) || !f.authority.every(id => authorities.has(id)))) return null;
    choice = { token:value.choice.token, revision:value.choice.revision, ...checked };
  }
  return { sources, incomplete:value.incomplete, digest:value.digest, ...(value.stale ? {stale:true as const} : {}), ...(choice ? {choice} : {}) };
}

export function maintenanceArtifact(value: unknown, state: NonNullable<ReturnType<typeof maintenanceState>>) {
  if (!record(value) || !exact(value, ["token","changes","remaps"]) || !state.choice || value.token !== state.choice.token ||
      !ids(value.changes,findingId,40) || value.changes.length !== state.choice.selected.length ||
      !value.changes.every(id => state.choice!.selected.includes(id)) || !Array.isArray(value.remaps) || value.remaps.length > 4096) return null;
  const mapped = new Set<number>();
  for (const row of value.remaps) {
    if (!record(row) || !exact(row, ["finding","lines","capability","scenario","treatment"]) || typeof row.finding !== "string" ||
        !state.choice.selected.includes(row.finding) || !Array.isArray(row.lines) || !row.lines.length || row.lines.length > 4096 ||
        !positive(row.capability) || row.capability > 32 || !positive(row.scenario) || row.scenario > 32 || !text(row.treatment,320)) return null;
    for (const line of row.lines) {
      if (!positive(line) || mapped.has(line) || !state.sources.some(s => s.id === "L"+line && s.kind === "archived") ||
          !state.choice.review.findings.some(f => f.id === row.finding && f.authority.includes("L"+line))) return null;
      mapped.add(line);
    }
  }
  return { token:value.token, changes:value.changes, remaps:value.remaps };
}
