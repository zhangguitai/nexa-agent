import { useState } from "react";
import { downloadJson, shortSeal } from "../lib/download";
import { verifyEvidenceBundle } from "../services/api";
import { useToastStore } from "../store/useToastStore";
import type { EvidenceBundle } from "../types";
import { Icon } from "./Icon";

interface EvidencePackProps {
  bundle: EvidenceBundle;
  compact?: boolean;
}

export function EvidencePack({ bundle, compact = false }: EvidencePackProps) {
  const pushToast = useToastStore((state) => state.push);
  const [verifying, setVerifying] = useState(false);
  const [result, setResult] = useState<{ valid: boolean; detail: string } | null>(null);

  const handleDownload = () => {
    downloadJson(`nexa-evidence-${bundle.id || bundle.seal.slice(0, 10)}.json`, bundle);
    pushToast("证据包已导出", `封存码 ${shortSeal(bundle.seal)} · 可离线重算 SHA-256`, "success");
  };

  const handleVerify = async () => {
    setVerifying(true);
    try {
      const report = await verifyEvidenceBundle(bundle);
      const failed = report.checks.find((check) => !check.ok);
      setResult({
        valid: report.valid,
        detail: report.valid
          ? `${report.checks.filter((check) => check.ok).length}/${report.checks.length} 项校验通过`
          : failed?.detail || "证据包内容可能被修改",
      });
      pushToast(
        report.valid ? "证据包校验通过" : "证据包校验失败",
        report.valid
          ? `封存码 ${shortSeal(report.seal)} 与全部载荷一致`
          : failed?.detail || "证据包内容可能被修改",
        report.valid ? "success" : "warning",
      );
    } catch (error) {
      pushToast("校验请求失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className={"evidence-pack" + (compact ? " compact" : "")}>
      <div className="evidence-pack-info">
        <span className="evidence-pack-badge">
          <Icon name="fingerprint" size={15} /> 证据包已封存
        </span>
        <code title={bundle.seal}>{shortSeal(bundle.seal)}</code>
        <small>
          {bundle.sources.length} 条来源 · {bundle.answer.chars} 字 · SHA-256
        </small>
      </div>
      <div className="evidence-pack-actions">
        <button type="button" className="text-button" onClick={handleDownload}>
          <Icon name="download" size={14} /> 导出 JSON
        </button>
        <button
          type="button"
          className="text-button"
          onClick={() => void handleVerify()}
          disabled={verifying}
        >
          <Icon name={verifying ? "loader-circle" : "shield-check"} size={14} />{" "}
          {verifying ? "校验中…" : "校验完整性"}
        </button>
      </div>
      {result ? (
        <span className={"evidence-pack-result " + (result.valid ? "ok" : "bad")}>
          <Icon name={result.valid ? "check" : "triangle-alert"} size={13} /> {result.detail}
        </span>
      ) : null}
    </div>
  );
}
