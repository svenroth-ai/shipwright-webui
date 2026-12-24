import { DocumentMarkdown } from "../external/SmartViewer/DocumentMarkdown";
import { scanFences } from "../../lib/orgProposedGrammar";
import { sha256Hex } from "../../lib/orgBlockDigest";

const heading = /^## (ADR-\d{1,9}|D[0-9A-F]{32}) \[([^\]]+)\] ([a-z0-9][a-z0-9-]*)\r?$/;
const marker = /^<!-- proposal: ([0-9a-f]{32}) -->\r?$/;

function decisionEntries(text: string) {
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
  const tidy = entries.map((entry) => {
    let length = 9;
    while (length < entry.key.length && entries.some((other) => other.index !== entry.index && other.key.startsWith(entry.key.slice(0, length)))) length++;
    return { ...entry, label: entry.key.slice(0, length) };
  }).sort((a, b) => Date.parse(a.time) - Date.parse(b.time) || a.index - b.index);
  return { preamble: lines.slice(0, starts[0] ?? lines.length).join("\n"), entries: tidy };
}

export function DecisionLogDisplay({ text }: { text: string }) {
  const { preamble, entries } = decisionEntries(text);
  if (entries.length === 0) return <DocumentMarkdown text={text} />;
  return <div className="grid gap-3">
    {preamble.trim() && <DocumentMarkdown text={preamble} />}
    {entries.map((entry) => <section key={entry.index} className="org-card org-form min-w-0">
      <h2>Decision {entry.label}</h2>
      <p className="org-meta"><time dateTime={entry.time}>{entry.time.slice(0, 10)}</time> · {entry.lead}</p>
      <DocumentMarkdown text={entry.text} />
      <details><summary className="btn-outline btn-row-level cursor-pointer">Decision reference</summary><p className="[overflow-wrap:anywhere]">{entry.reference}</p></details>
    </section>)}
    <details><summary className="btn-outline btn-row-level cursor-pointer">Original decision log</summary><DocumentMarkdown text={text} /></details>
  </div>;
}
