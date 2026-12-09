import { CheckCircle2 } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { glossaryLookup } from "../../lib/glossary";

// A07 teaching empty state — copy lifted VERBATIM from the approved
// prototype (Spec/prototype/screens/inbox.js). One sentence + exactly
// one action (go to the board, where the running work lives). The
// "approval gate" jargon carries its glossary explanation right here.
export function InboxEmptyState() {
  const navigate = useNavigate();
  return (
    <div
      className="inbox-card inbox-empty-card flex !max-w-[600px] flex-col items-start p-6 text-left"
      data-testid="inbox-empty"
    >
      <span className="inbox-empty-icon" aria-hidden="true">
        <CheckCircle2 size={22} />
      </span>
      <p
        className="text-lg font-semibold"
        style={{ color: "var(--color-text)" }}
      >
        Your inbox is clear
      </p>
      <p
        className="mt-2 text-sm"
        style={{ color: "var(--color-muted)", lineHeight: 1.55 }}
        data-testid="inbox-empty-sentence"
      >
        When Shipwright needs a decision from you mid-run — a question, or
        an{" "}
        <span
          data-testid="inbox-empty-gloss-approval-gate"
          title={glossaryLookup("approval gate")}
          style={{
            textDecorationLine: "underline",
            textDecorationStyle: "dotted",
            cursor: "help",
          }}
        >
          approval gate
        </span>{" "}
        — it lands here so you never have to watch the terminal. Nothing is
        waiting right now.
      </p>
      <button
        type="button"
        onClick={() => navigate("/")}
        data-testid="inbox-empty-cta"
        className="sw-btn mt-4 inline-flex items-center gap-1.5 rounded-[var(--radius-button)] px-4 py-2 pointer-coarse:min-h-[44px] text-[13px] font-semibold transition-colors"
        style={{
          border: "1px solid var(--color-border)",
          color: "var(--color-text)",
          background: "var(--color-muted-bg)",
        }}
      >
        Go to the board
      </button>
    </div>
  );
}
