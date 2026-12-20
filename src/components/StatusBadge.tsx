import { memo } from "react";

export interface StatusBadgeProps {
  label: string;
  tone?: "ready" | "running" | "warning" | "danger" | string;
}

export const StatusBadge = memo(function StatusBadge({ label, tone = "ready" }: StatusBadgeProps) {
  return (
    <span className={"status-pill " + tone}>
      <i />
      {label}
    </span>
  );
});
