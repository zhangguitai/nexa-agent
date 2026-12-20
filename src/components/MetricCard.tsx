import { memo, type ReactNode } from "react";
import { Icon } from "./Icon";

export interface MetricCardProps {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: string;
  tone?: "mint" | "blue" | "coral" | "violet" | "amber";
}

export const MetricCard = memo(function MetricCard({
  label,
  value,
  hint,
  icon = "activity",
  tone = "mint",
}: MetricCardProps) {
  return (
    <article className={"metric-tile tone-" + tone}>
      <span className="metric-tile-icon">
        <Icon name={icon} size={18} />
      </span>
      <small>{label}</small>
      <strong>{value}</strong>
      {hint ? <em>{hint}</em> : null}
    </article>
  );
});
