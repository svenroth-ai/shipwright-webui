/*
 * Diagnostics — CLI version gate + launcher availability + session counts.
 * Backed by GET /api/diagnostics.
 *
 * Three cards (Versions, Claude CLI, Sessions) with one name/value row per fact,
 * rows separated by hairlines; on a phone the value moves to the right edge and
 * the title bar gets a back arrow to More (styles/settings-pages.css).
 * Load-bearing testids preserved (`diagnostics-page`, `diagnostics-error`,
 * `cli-supported-badge`).
 */

import type { ReactNode } from "react";
import { useDiagnostics } from "../hooks/useDiagnostics";
import { useWidthClass } from "../hooks/useWidthClass";
import { PageHead } from "../components/common/PageHead";

export default function DiagnosticsPage() {
  const { data, error, isLoading } = useDiagnostics();
  const phone = useWidthClass() === "compact";

  return (
    <div
      className="flex h-full flex-col bg-[var(--color-bg)]"
      data-testid="diagnostics-page"
    >
      {/* A05: shared <PageHead> — 92px anthracite bar, uniform across pages. */}
      <PageHead
        title="Diagnostics"
        testId="diagnostics-header"
        back={phone ? { to: "/more", label: "Back to More" } : undefined}
      />

      <div className="flex-1 overflow-y-auto">
        <div
          className="page-container phone-gutter w-full"
          style={{ paddingTop: "24px", paddingBottom: "24px" }}
        >
          {isLoading ? (
            <div
              className="text-[13px]"
              style={{ color: "var(--color-muted)", padding: "32px 0" }}
            >
              Loading diagnostics…
            </div>
          ) : error || !data ? (
            <div
              data-testid="diagnostics-error"
              role="alert"
              className="rounded-[var(--radius-card)] text-[13px]"
              style={{
                padding: "16px 20px",
                background: "var(--color-error-bg)",
                color: "var(--color-error)",
                border: "1px solid var(--color-error)",
              }}
            >
              Error loading diagnostics: {error ? String(error) : "unknown"}
            </div>
          ) : (
            <div className="flex flex-col" style={{ gap: "16px" }}>
              <Section title="Versions">
                <KV label="WebUI version" value={data.app.version} />
                <KV
                  label="Shipwright plugin version"
                  value={data.shipwrightPlugin?.version ?? "(not detected)"}
                />
              </Section>

              <Section
                title="Claude CLI"
                note={
                  data.claudeCli.supported ? null : (
                    <div className="diag-note" data-testid="cli-upgrade-hint">
                      Install / upgrade the Claude CLI:{" "}
                      <code>claude install latest</code>. Version ≥{" "}
                      <code>{data.claudeCli.minSupported}</code> is required.
                    </div>
                  )
                }
              >
                <KV
                  label="Detected"
                  value={data.claudeCli.raw || "(not found on PATH)"}
                />
                <KV
                  label="Parsed"
                  value={
                    data.claudeCli.parsed
                      ? `${data.claudeCli.parsed.major}.${data.claudeCli.parsed.minor}.${data.claudeCli.parsed.patch}`
                      : "—"
                  }
                />
                <KV
                  label="Minimum supported"
                  value={data.claudeCli.minSupported}
                />
                <KV
                  label="Supported?"
                  value={
                    <span
                      className="inline-flex items-center rounded-[999px] font-semibold"
                      style={{
                        padding: "2px 10px",
                        fontSize: "12px",
                        background: data.claudeCli.supported
                          ? "var(--color-success-bg)"
                          : "var(--color-error-bg)",
                        color: data.claudeCli.supported
                          ? "var(--color-success-text)"
                          : "var(--color-error)",
                      }}
                      data-testid="cli-supported-badge"
                    >
                      {data.claudeCli.supported ? "yes" : "no"}
                    </span>
                  }
                />
              </Section>

              <Section title="Sessions">
                <KV label="Total tracked" value={data.sessions.total} />
                {Object.entries(data.sessions.byState).map(([state, count]) => (
                  <KV key={state} label={state} value={count} />
                ))}
              </Section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="diag-card">
      <h2 className="diag-title">{title}</h2>
      <dl className="diag-rows">{children}</dl>
      {note}
    </section>
  );
}

function KV({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="diag-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
