import type { ReactNode } from "react";

export interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
  compact?: boolean;
}

export function PageHeader({ eyebrow, title, subtitle, actions, compact }: PageHeaderProps) {
  return (
    <div className={"page-heading" + (compact ? " is-compact" : "")}>
      <div>
        {eyebrow ? <span className="page-eyebrow">{eyebrow}</span> : null}
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
      {actions ? <div className="heading-actions">{actions}</div> : null}
    </div>
  );
}
