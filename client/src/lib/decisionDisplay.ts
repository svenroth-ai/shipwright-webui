import { scanFences } from "./orgProposedGrammar";
import { sha256Hex } from "./orgBlockDigest";

const heading = /^## (ADR-\d{1,9}|D[0-9A-F]{32}) \[([^\]]+)\] ([a-z0-9][a-z0-9-]*)\r?$/;
const marker = /^<!-- proposal: ([0-9a-f]{32}) -->\r?$/;

export function decisionEntries(text: string) {
  const lines = text.split("\n");
  const { fenced } = scanFences(lines, "logged");
  const starts = lines.flatMap((line, index) => !fenced.has(index) && heading.test(line) ? [index] : []);
  const entries = starts.map((start, index) => {
    const [, reference, time, lead] = heading.exec(lines[start])!;
    const rows = lines.slice(start + 1, starts[index + 1] ?? lines.length);
    const fingerprint = rows.slice(0, 2).map((row) => marker.exec(row)?.[1]).find(Boolean);
    const key = reference.startsWith("D") ? reference
      : "D" + (fingerprint ?? sha256Hex(new TextEncoder().encode(`${reference} ${time} ${lead}`)).slice(0, 32)).toUpperCase();
    return { reference, time, lead, key, text: rows.join("\n"), index };
  });
  // A legacy fingerprint can equal another decision's full identity. Keep the
  // actual D reference stable and derive the legacy display alias from its heading.
  for (const entry of entries) {
    if (entry.reference.startsWith("ADR-") && entries.some(other => other.index !== entry.index && other.key === entry.key)) {
      entry.key = "D" + sha256Hex(new TextEncoder().encode(`${entry.reference} ${entry.time} ${entry.lead}`)).slice(0, 32).toUpperCase();
    }
  }
  const tidy = entries.map((entry) => {
    let length = 9;
    while (length < entry.key.length && entries.some((other) => other.index !== entry.index && other.key.startsWith(entry.key.slice(0, length)))) length++;
    return { ...entry, label: entry.key.slice(0, length) };
  }).sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.index - b.index);
  return { preamble: lines.slice(0, starts[0] ?? lines.length).join("\n"), entries: tidy };
}


/** Read the structured final source pointer, never a reference mentioned in the rule text. */
export function learningDecisionReference(line: string): string | undefined {
  return / → decision_log\.md (ADR-\d+|D[0-9A-F]{32}) \(learning\.[a-z0-9._:-]+\)$/.exec(line.trimEnd())?.[1];
}

export function decisionReferenceLabel(line: string, log: string | undefined): string | undefined {
  const reference = learningDecisionReference(line);
  if (!reference) return undefined;
  if (log === undefined) return reference;
  const entries = decisionEntries(log).entries;
  const matched = entries.filter(entry => entry.reference === reference ||
    (entry.reference.startsWith("ADR-") && reference.startsWith("ADR-") && Number(entry.reference.slice(4)) === Number(reference.slice(4))));
  return matched.length === 1 ? matched[0].label : reference;
}
