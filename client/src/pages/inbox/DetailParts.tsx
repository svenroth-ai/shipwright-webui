/*
 * The pieces every Inbox detail is built from (FR-01.38): the head with the
 * kind's icon, chip and title, the labelled facts and the button row. Light
 * surface in both frames (side panel and bottom sheet). Styles:
 * styles/inbox-detail.css.
 */
import type { ReactNode } from "react";
import { AlertCircle, Bell, Clock, Info, Sparkles, Users } from "lucide-react";

const ICONS = { ask: AlertCircle, lead: Users, notice: Info, reminder: Bell, parked: Clock, assistant: Sparkles } as const;
export type DetailIcon = keyof typeof ICONS;

export const capitalised = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

export function DetailHero({ icon, chip, title }: { icon: DetailIcon; chip: ReactNode; title: string }) {
  const Icon = ICONS[icon];
  return (
    <div className="detail-hero">
      <span className="detail-icon" data-icon={icon} aria-hidden="true">
        <Icon size={22} />
      </span>
      {chip}
      <h3 className="detail-title">{title}</h3>
    </div>
  );
}

export function DetailFact({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <div className="detail-fact">
      <dt>{label}</dt>
      <dd data-testid={testId}>{children}</dd>
    </div>
  );
}
