import { DocumentMarkdown } from "../external/SmartViewer/DocumentMarkdown";
import { decisionEntries } from "../../lib/decisionDisplay";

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
