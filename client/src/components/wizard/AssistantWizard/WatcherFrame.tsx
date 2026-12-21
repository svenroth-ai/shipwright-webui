import { useEffect, useRef, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import "./watcher-wizard.css";

const phases = ["Access", "Sources", "Settings"];

export function WatcherFrame({ step, testId, title, hint, back, next, disabled, blocker, count, label = "Next", children }: {
  step: number; testId: string; title: string; hint: ReactNode; back?: () => void; next: () => void;
  disabled: boolean; blocker?: string | null; count: string; label?: string; children: ReactNode;
}) {
  const frame = useRef<HTMLElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const body = useRef<HTMLElement>(null);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    heading.current?.focus({ preventScroll: true });
  }, [step]);

  useEffect(() => {
    const viewport = window.visualViewport;
    const sheet = frame.current;
    if (!viewport || !sheet) return;
    const fitKeyboard = () => {
      const bottom = viewport.height + viewport.offsetTop;
      if (viewport.scale === 1 && window.innerHeight - viewport.height > 80) {
        sheet.style.maxHeight = `max(0px, min(100%, ${bottom - sheet.getBoundingClientRect().top}px))`;
      } else sheet.style.removeProperty("max-height");
    };
    viewport.addEventListener("resize", fitKeyboard);
    viewport.addEventListener("scroll", fitKeyboard);
    return () => {
      viewport.removeEventListener("resize", fitKeyboard);
      viewport.removeEventListener("scroll", fitKeyboard);
    };
  }, []);

  return <section ref={frame} className="lw-form-surface lw-desktop-form watcher-frame" data-testid={testId}>
    <header className="watcher-header">
      <ol className="watcher-progress" aria-label="Watcher setup progress">
        {phases.map((phase, index) => <li key={phase} aria-current={index === step ? "step" : undefined}>
          <span className="watcher-progress-circle" aria-hidden="true">{index < step ? <Check size={15} /> : index + 1}</span>
          <span>{phase}{index < step && <span className="sr-only"> completed</span>}</span>
        </li>)}
      </ol>
      <h1 ref={heading} tabIndex={-1}>{title}</h1>
      <p>{hint}</p>
    </header>
    <article ref={body} className="watcher-body" tabIndex={0} aria-label={phases[step]}>
      {children}
    </article>
    <footer className="watcher-footer lw-desktop-form-footer">
      {disabled && blocker && <p role="status" className="watcher-blocker" data-testid="assistant-wizard-blocker">{blocker}</p>}
      <button type="button" className="btn-outline" data-testid="assistant-wizard-back" onClick={back} disabled={!back}><ArrowLeft size={16} aria-hidden="true" /> Back</button>
      <span className="watcher-count" role="status">{count}</span>
      <button type="button" className="btn-primary" data-testid="assistant-wizard-next" onClick={next} disabled={disabled}>
        {label}{label === "Next" && <ArrowRight size={16} aria-hidden="true" />}
      </button>
    </footer>
  </section>;
}
