import type { SourceRef } from "../../lib/orgProposedView";

const evidenceDate = new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" });

function SourceDate({ time }: { time: string }) {
  const date = new Date(time);
  return Number.isNaN(date.valueOf()) ? null : <> · <time dateTime={time}>{evidenceDate.format(date)}</time></>;
}

export function LearningSourceSummary({ source }: { source: SourceRef }) {
  switch (source.kind) {
    case "known":
      return <>{source.session.startsWith("_codex-") ? "Codex observation" : "Session observation"}<SourceDate time={source.time} /> · Message {source.message}</>;
    case "file":
      return <>Project file · {source.path.at(-1)} · Line {source.line}</>;
    case "event":
      return <>Journal event</>;
    case "decision":
      return <>Operator note · {source.adr.startsWith("D") ? source.adr : "ADR-" + source.adr}</>;
    case "rejected":
      return <>Operator rejection<SourceDate time={source.time} /></>;
    case "unknown":
      return <>Source unknown</>;
  }
}
