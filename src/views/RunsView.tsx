import { useCallback, useEffect, useMemo, useState } from "react";
import { clearRuntimeRuns, listRuntimeRuns } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import { useToastStore } from "../store/useToastStore";
import { EvidencePack } from "../components/EvidencePack";
import { Icon } from "../components/Icon";
import { MetricCard } from "../components/MetricCard";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";
import type { RunEvent, RunRecord } from "../types";

function displayRunTime(run: RunRecord): string {
  const raw = run.createdAt || (run.origin === "server" ? run.time : "");
  if (raw && raw.includes("T")) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleString("zh-CN", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
      });
    }
  }
  return run.time;
}

function buildReplayEvents(run: RunRecord): RunEvent[] {
  if (run.events?.length) return run.events;
  const steps = run.steps.length
    ? run.steps
    : ([
        ["理解目标", "解析任务目标与交付标准"],
        ["检索证据", "调用知识库与工具收集事实"],
        ["生成交付物", "整理结论、来源与风险提示"],
      ] as Array<[string, string]>);
  return steps.map(([label, detail], index) => ({
    t: index * 600,
    event: "step",
    label,
    detail,
    status: run.status === "failed" ? "error" : "done",
  }));
}

function RunReplay({ run }: { run: RunRecord }) {
  const events = useMemo(() => buildReplayEvents(run), [run]);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const current = events[Math.min(index, events.length - 1)];

  useEffect(() => {
    if (!playing) return;
    if (index >= events.length - 1) {
      setPlaying(false);
      return;
    }
    const prevT = events[index]?.t ?? 0;
    const nextT = events[index + 1]?.t ?? prevT + 650;
    const gap = Math.max(260, Math.min(1100, nextT - prevT || 650));
    const timer = window.setTimeout(() => {
      setIndex((prev) => Math.min(prev + 1, events.length - 1));
    }, gap / speed);
    return () => window.clearTimeout(timer);
  }, [playing, index, events, speed]);

  const togglePlay = () => {
    if (playing) {
      setPlaying(false);
      return;
    }
    if (index >= events.length - 1) setIndex(0);
    setPlaying(true);
  };

  const totalMs = events[events.length - 1]?.t ?? 0;

  return (
    <div className="replay-panel">
      <div className="replay-controls">
        <button
          className="replay-play"
          type="button"
          onClick={togglePlay}
          aria-label={playing ? "暂停回放" : "播放回放"}
        >
          <Icon name={playing ? "pause" : "play"} size={15} />
          {playing ? "暂停" : index >= events.length - 1 ? "重播" : "回放"}
        </button>
        <button
          className="icon-button tiny"
          type="button"
          onClick={() => {
            setPlaying(false);
            setIndex((prev) => Math.max(0, prev - 1));
          }}
          disabled={index === 0}
          aria-label="上一步"
        >
          <Icon name="skip-back" size={14} />
        </button>
        <button
          className="icon-button tiny"
          type="button"
          onClick={() => {
            setPlaying(false);
            setIndex((prev) => Math.min(events.length - 1, prev + 1));
          }}
          disabled={index >= events.length - 1}
          aria-label="下一步"
        >
          <Icon name="skip-forward" size={14} />
        </button>
        <div className="replay-speed" role="group" aria-label="回放速度">
          {[1, 2, 4].map((value) => (
            <button
              key={value}
              type="button"
              className={speed === value ? "active" : ""}
              onClick={() => setSpeed(value)}
            >
              {value}x
            </button>
          ))}
        </div>
        <span className="replay-progress">
          {Math.min(index + 1, events.length)} / {events.length} 步 · {(totalMs / 1000).toFixed(1)}s
        </span>
      </div>

      <input
        className="replay-scrubber"
        type="range"
        min={0}
        max={Math.max(0, events.length - 1)}
        value={Math.min(index, events.length - 1)}
        onChange={(event) => {
          setPlaying(false);
          setIndex(Number(event.target.value));
        }}
        aria-label="回放进度"
      />

      {current ? (
        <div className={"replay-current " + current.status}>
          <div className="replay-current-head">
            <span className="replay-time">+{(current.t / 1000).toFixed(2)}s</span>
            <strong>{current.label}</strong>
            <StatusBadge
              label={current.status === "error" ? "异常" : current.status === "running" ? "进行中" : "完成"}
              tone={
                current.status === "error" ? "danger" : current.status === "running" ? "running" : "ready"
              }
            />
          </div>
          <p>{current.detail || "该步骤无附加说明"}</p>
        </div>
      ) : null}

      <div className="replay-timeline" role="list">
        {events.map((item, i) => (
          <button
            type="button"
            key={item.label + i}
            role="listitem"
            className={(i === index ? "active " : "") + item.status}
            onClick={() => {
              setPlaying(false);
              setIndex(i);
            }}
          >
            <span className="replay-node" />
            <span className="replay-step-time">+{(item.t / 1000).toFixed(1)}s</span>
            <span className="replay-step-label">{item.label}</span>
          </button>
        ))}
      </div>

      {index >= events.length - 1 && run.outputPreview ? (
        <div className="replay-output">
          <span>最终输出预览（{run.outputChars || run.outputPreview.length} 字）</span>
          <p>{run.outputPreview}</p>
        </div>
      ) : null}
    </div>
  );
}

export function RunsView() {
  const runs = useAppStore((state) => state.runs);
  const clearRuns = useAppStore((state) => state.clearRuns);
  const pushToast = useToastStore((state) => state.push);
  const [filter, setFilter] = useState<"all" | "success" | "failed">("all");
  const [expanded, setExpanded] = useState<string | null>(runs[0]?.id ?? null);
  const [serverRuns, setServerRuns] = useState<RunRecord[]>([]);
  const [syncing, setSyncing] = useState(true);
  const [clearing, setClearing] = useState(false);

  const refreshServerRuns = useCallback(async () => {
    setSyncing(true);
    try {
      const data = await listRuntimeRuns();
      setServerRuns(data.runs);
    } catch {
      // Keep local browser history if the server ledger is temporarily unavailable.
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void refreshServerRuns();
  }, [refreshServerRuns]);

  const mergedRuns = useMemo(() => {
    const seen = new Set(serverRuns.map((run) => run.id));
    return [...serverRuns, ...runs.filter((run) => !seen.has(run.id))];
  }, [runs, serverRuns]);

  const visible = useMemo(
    () => mergedRuns.filter((run) => (filter === "all" ? true : run.status === filter)),
    [filter, mergedRuns],
  );
  const successCount = mergedRuns.filter((run) => run.status === "success").length;
  const successRate = mergedRuns.length ? Math.round((successCount / mergedRuns.length) * 100) : 0;
  const totalSources = mergedRuns.reduce((sum, run) => sum + (run.sources ?? 0), 0);
  const sealedRuns = mergedRuns.filter((run) => Boolean(run.evidenceSeal || run.evidence?.seal)).length;
  const multiAgentRuns = mergedRuns.filter(
    (run) => run.agent.includes("多智能体") || run.trigger === "真实工作流",
  ).length;

  const exportRuns = () => {
    const blob = new Blob([JSON.stringify(mergedRuns, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "nexa-runs.json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    pushToast("运行记录已导出", "已保存为 nexa-runs.json", "success");
  };

  return (
    <div className="view runs-view">
      <PageHeader
        eyebrow="EXECUTION OBSERVABILITY"
        title="运行记录"
        subtitle="查看每次对话与工作流的执行模式、耗时、来源与完整步骤轨迹。"
        actions={
          <>
            <button
              className="secondary-button"
              type="button"
              onClick={() => void refreshServerRuns()}
              disabled={syncing}
            >
              <Icon name={syncing ? "loader-circle" : "refresh"} size={16} /> {syncing ? "同步中" : "刷新"}
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={exportRuns}
              disabled={!mergedRuns.length}
            >
              <Icon name="download" size={16} /> 导出 JSON
            </button>
            <button
              className="secondary-button"
              type="button"
              onClick={() => {
                setClearing(true);
                clearRuntimeRuns()
                  .catch(() => undefined)
                  .finally(() => {
                    clearRuns();
                    setServerRuns([]);
                    setClearing(false);
                    pushToast("已清空运行记录", "服务端运行账本与本地浏览器历史均已清除", "neutral");
                  });
              }}
              disabled={!mergedRuns.length || clearing}
            >
              <Icon name="trash" size={16} /> 清空
            </button>
          </>
        }
      />

      <div className="value-metric-strip">
        <MetricCard
          label="运行总数"
          value={mergedRuns.length}
          hint="服务端账本 + 本地历史"
          icon="activity"
          tone="blue"
        />
        <MetricCard
          label="成功率"
          value={successRate + "%"}
          hint={successCount + " 次成功"}
          icon="gauge"
          tone="mint"
        />
        <MetricCard
          label="多智能体运行"
          value={multiAgentRuns}
          hint="四角色协作"
          icon="users"
          tone="violet"
        />
        <MetricCard label="证据来源" value={totalSources} hint="RAG 引用合计" icon="book-open" tone="amber" />
      </div>

      <div className="runs-panel panel">
        <div className="runs-toolbar">
          <div className="segmented-filter">
            {(
              [
                ["all", "全部"],
                ["success", "成功"],
                ["failed", "失败"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={filter === key ? "active" : ""}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="runs-toolbar-right">
            <span className="trace-badge">已封存证据包 {sealedRuns}</span>
            <span className="trace-badge">{visible.length} 条记录</span>
          </div>
        </div>

        <div className="run-table">
          <div className="run-table-head">
            <span>运行 / 触发</span>
            <span>Agent</span>
            <span>模式</span>
            <span>耗时</span>
            <span>来源</span>
            <span>状态</span>
          </div>
          <div className="run-table-body">
            {visible.map((run) => (
              <div key={run.id}>
                <button
                  className="run-table-row"
                  type="button"
                  data-action="toggle-run"
                  aria-expanded={expanded === run.id}
                  onClick={() => setExpanded(expanded === run.id ? null : run.id)}
                >
                  <span className="run-identity">
                    <span className="run-status-icon">
                      <Icon
                        name={
                          run.status === "success"
                            ? "check"
                            : run.status === "failed"
                              ? "triangle-alert"
                              : "loader-circle"
                        }
                        size={15}
                      />
                    </span>
                    <span>
                      <strong>{run.name}</strong>
                      <small>
                        {run.id} · {run.trigger} · {displayRunTime(run)}
                        <em className={"run-origin " + (run.origin === "server" ? "server" : "local")}>
                          {run.origin === "server" ? "服务端账本" : "本地历史"}
                        </em>
                      </small>
                    </span>
                  </span>
                  <span>{run.agent}</span>
                  <span>{run.mode === "llm" ? "LLM" : run.mode === "demo-fallback" ? "降级" : "DEMO"}</span>
                  <span>{run.duration}</span>
                  <span>{run.sources ?? 0}</span>
                  <span>
                    <StatusBadge
                      label={run.status === "success" ? "成功" : run.status === "failed" ? "失败" : "运行中"}
                      tone={
                        run.status === "success" ? "ready" : run.status === "failed" ? "danger" : "running"
                      }
                    />
                  </span>
                </button>
                {expanded === run.id ? (
                  <div className="run-detail">
                    {run.evidence ? <EvidencePack bundle={run.evidence} /> : null}
                    <div className="run-output-card replay-card">
                      <div className="run-detail-title">
                        <span className="section-kicker">RUN REPLAY</span>
                        <strong>事件时间线回放</strong>
                        <small>{(run.events?.length ?? run.steps.length) + " 个事件"}</small>
                      </div>
                      <RunReplay key={run.id} run={run} />
                    </div>
                    <div className="run-output-card">
                      <div className="run-detail-title">
                        <span className="section-kicker">EXECUTION TRACE</span>
                        <strong>执行步骤与输出</strong>
                        <small>{run.tokens}</small>
                      </div>
                      <div className="run-trace">
                        {run.steps.map(([step, status], index) => (
                          <div className="run-trace-step" key={step + index}>
                            <span>{String(index + 1).padStart(2, "0")}</span>
                            <div>
                              <strong>{step}</strong>
                              <small>{status}</small>
                            </div>
                            <Icon name="check" size={14} />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            ))}
            {!visible.length ? (
              <div className="empty-state">
                <Icon name="activity" size={24} />
                <strong>暂无运行记录</strong>
                <p>在智能对话或工作流中执行一次任务后会自动记录。</p>
              </div>
            ) : null}
          </div>
          <div className="run-table-footer">
            <span>
              显示 {visible.length} / {mergedRuns.length} 条
            </span>
            <span>服务端运行账本 + 本地历史 · 证据包 SHA-256 封存 · 支持 JSON 导出</span>
          </div>
        </div>
      </div>
    </div>
  );
}
