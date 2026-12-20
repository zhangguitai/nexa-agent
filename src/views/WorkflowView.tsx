import { useCallback, useMemo, useRef, useState } from "react";
import { planWorkflow } from "../services/api";
import { streamSSE } from "../lib/sse";
import { buildWorkflowGoal, findWorkflowNodeForEvent, workflowLogForEvent } from "../lib/workflow";
import { nowTime, useAppStore } from "../store/useAppStore";
import { useToastStore } from "../store/useToastStore";
import type { RunRecord, RuntimeMode, WorkflowNode } from "../types";
import { Icon } from "../components/Icon";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";

function layoutNodes(nodes: WorkflowNode[]): Array<WorkflowNode & { x: number; y: number }> {
  return nodes.map((node, index) => ({
    ...node,
    x: node.x ?? 32 + index * 208,
    y: node.y ?? 208,
  }));
}

function edgePath(
  source: WorkflowNode & { x: number; y: number },
  target: WorkflowNode & { x: number; y: number },
): string {
  const startX = source.x + 168;
  const startY = source.y + 52;
  const endX = target.x;
  const endY = target.y + 52;
  const middle = (startX + endX) / 2;
  return (
    "M " +
    startX +
    " " +
    startY +
    " C " +
    middle +
    " " +
    startY +
    ", " +
    middle +
    " " +
    endY +
    ", " +
    endX +
    " " +
    endY
  );
}

export function WorkflowView() {
  const workflow = useAppStore((state) => state.workflow);
  const setWorkflowGoal = useAppStore((state) => state.setWorkflowGoal);
  const setWorkflowNodes = useAppStore((state) => state.setWorkflowNodes);
  const setWorkflowMode = useAppStore((state) => state.setWorkflowMode);
  const setWorkflowRunning = useAppStore((state) => state.setWorkflowRunning);
  const setWorkflowLogs = useAppStore((state) => state.setWorkflowLogs);
  const appendWorkflowLog = useAppStore((state) => state.appendWorkflowLog);
  const setSelectedWorkflowNode = useAppStore((state) => state.setSelectedWorkflowNode);
  const updateWorkflowNode = useAppStore((state) => state.updateWorkflowNode);
  const resetWorkflow = useAppStore((state) => state.resetWorkflow);
  const addRun = useAppStore((state) => state.addRun);
  const pushToast = useToastStore((state) => state.push);

  const [planning, setPlanning] = useState(false);
  const [liveOutput, setLiveOutput] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const outputRef = useRef("");
  const outputRafRef = useRef<number | null>(null);
  const runStatsRef = useRef({
    startedAt: 0,
    deltaChars: 0,
    sources: 0,
    reviewScore: null as number | null,
    mode: "demo" as RuntimeMode,
  });

  const nodes = useMemo(() => layoutNodes(workflow.nodes), [workflow.nodes]);
  const selected = nodes.find((node) => node.id === workflow.selectedNodeId) ?? nodes[0];
  const stageWidth = Math.max(1280, 32 + nodes.length * 208 + 220);

  const markRole = useCallback((role: string, status: WorkflowNode["status"]) => {
    const store = useAppStore.getState();
    const target = store.workflow.nodes.find((node) => node.role === role);
    if (!target) return;
    if (status === "running" && target.status === "done") return;
    store.updateWorkflowNode(target.id, { status });
  }, []);

  const resetNodeStatuses = useCallback(() => {
    const store = useAppStore.getState();
    store.workflow.nodes.forEach((node) => store.updateWorkflowNode(node.id, { status: "idle" }));
  }, []);

  const generatePlan = async () => {
    const goal = workflow.goal.trim();
    if (!goal) {
      pushToast("请填写工作流目标", "描述希望 Agent 完成的任务目标", "warning");
      return;
    }
    setPlanning(true);
    const controller = new AbortController();
    try {
      const result = await planWorkflow(goal, controller.signal);
      setWorkflowNodes(result.nodes, goal.slice(0, 16));
      setWorkflowMode(result.mode === "llm" ? "llm" : "demo");
      setWorkflowLogs([
        {
          title: "AI 已生成工作流",
          detail:
            result.mode === "llm"
              ? "真实模型规划 · " + result.nodes.length + " 个节点"
              : "本地模板规划 · " + result.nodes.length + " 个节点",
          time: nowTime(),
          type: "info",
        },
      ]);
      pushToast("工作流已生成", result.nodes.length + " 个节点已同步到画布", "success");
    } catch (error) {
      pushToast("生成失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setPlanning(false);
    }
  };

  const runWorkflow = async () => {
    if (workflow.running) return;
    if (!workflow.goal.trim()) {
      pushToast("缺少工作流目标", "请先描述目标或点击 AI 生成工作流", "warning");
      return;
    }
    resetNodeStatuses();
    const first = workflow.nodes[0];
    if (first) updateWorkflowNode(first.id, { status: "running" });
    setLiveOutput("");
    outputRef.current = "";
    runStatsRef.current = {
      startedAt: performance.now(),
      deltaChars: 0,
      sources: 0,
      reviewScore: null,
      mode: "demo",
    };
    setWorkflowLogs([
      { title: "工作流已启动", detail: "多智能体 SSE 协作流 · 真实执行", time: "刚刚", type: "info" },
    ]);
    setWorkflowRunning(true);
    pushToast("工作流已启动", "Planner → Researcher → Reviewer → Writer", "success");

    const controller = new AbortController();
    abortRef.current = controller;
    const runGoal = workflow.goal + "。" + buildWorkflowGoal(workflow.name, workflow.nodes);
    const run = runStatsRef.current;

    try {
      await streamSSE<any>("/api/agent/team/stream", {
        body: { goal: runGoal, messages: [{ role: "user", content: runGoal }] },
        signal: controller.signal,
        onEvent: (eventName, data) => {
          const stats = runStatsRef.current;
          if (eventName === "meta") {
            const mode: RuntimeMode = data?.mode === "llm" ? "llm" : "demo";
            stats.mode = mode;
            setWorkflowMode(mode);
            markRole("trigger", "running");
          } else if (eventName === "plan") {
            markRole("trigger", "done");
            markRole("planner", "done");
            markRole("researcher", "running");
          } else if (eventName === "trace") {
            const matched = findWorkflowNodeForEvent(eventName, data, workflow.nodes);
            if (matched) {
              if (matched.role === "researcher")
                markRole("researcher", data?.status === "error" ? "idle" : "done");
              else markRole(matched.role, "done");
            }
          } else if (eventName === "handoff") {
            const from = String(data?.from || "").toLowerCase();
            const to = String(data?.to || "").toLowerCase();
            const fromRole = from === "user" ? "" : from;
            if (fromRole) markRole(fromRole === "researcher" ? "researcher" : fromRole, "done");
            if (to && to !== "user") {
              const toRole = to === "researcher" ? "researcher" : to;
              markRole(toRole, "running");
            }
            if (to === "user") {
              markRole("writer", "done");
              markRole("notify", "running");
            }
          } else if (eventName === "sources") {
            stats.sources = Array.isArray(data) ? data.length : 0;
            markRole("researcher", "done");
          } else if (eventName === "review") {
            stats.reviewScore = Number(data?.score ?? 0);
            markRole("reviewer", "done");
            markRole("writer", "running");
          } else if (eventName === "delta") {
            const text = String(data?.text || "");
            stats.deltaChars += text.length;
            outputRef.current += text;
            markRole("writer", "running");
            if (outputRafRef.current === null) {
              outputRafRef.current = window.requestAnimationFrame(() => {
                outputRafRef.current = null;
                setLiveOutput(outputRef.current);
              });
            }
          } else if (eventName === "done") {
            workflow.nodes.forEach((node) => updateWorkflowNode(node.id, { status: "done" }));
            if (outputRafRef.current !== null) {
              window.cancelAnimationFrame(outputRafRef.current);
              outputRafRef.current = null;
            }
            setLiveOutput(outputRef.current);
          } else if (eventName === "error") {
            throw new Error(String(data?.message || "工作流执行失败"));
          }
          const log = workflowLogForEvent(eventName, data);
          if (log && eventName !== "delta") {
            appendWorkflowLog({
              ...log,
              time: ((performance.now() - stats.startedAt) / 1000).toFixed(1) + "s",
            });
          }
        },
      });

      if (controller.signal.aborted) return;
      workflow.nodes.forEach((node) => updateWorkflowNode(node.id, { status: "done" }));
      const duration = ((performance.now() - run.startedAt) / 1000).toFixed(1) + "s";
      appendWorkflowLog({
        title: "工作流执行完成",
        detail:
          "模式 " +
          run.mode +
          " · 来源 " +
          run.sources +
          " 个 · 输出 " +
          run.deltaChars +
          " 字" +
          (run.reviewScore !== null ? " · 审查分 " + run.reviewScore.toFixed(2) : ""),
        time: duration,
        type: "success",
      });
      const record: RunRecord = {
        id: "RUN-" + Math.random().toString(16).slice(2, 7).toUpperCase(),
        name: workflow.name,
        agent: "多智能体协作",
        trigger: "真实工作流",
        status: "success",
        duration,
        tokens: run.deltaChars + " 字",
        time: "刚刚",
        mode: run.mode,
        sources: run.sources,
        steps: workflow.nodes.map((node) => [node.title, "已完成"] as [string, string]),
      };
      addRun(record);
      pushToast("工作流执行成功", "四角色协作完成，结果已写入运行记录", "success");
    } catch (error) {
      if (!controller.signal.aborted) {
        markRole("trigger", "error");
        appendWorkflowLog({
          title: "执行失败",
          detail: error instanceof Error ? error.message : "未知错误",
          time: "刚刚",
          type: "warning",
        });
        pushToast("工作流执行失败", error instanceof Error ? error.message : "未知错误", "warning");
      }
    } finally {
      if (outputRafRef.current !== null) {
        window.cancelAnimationFrame(outputRafRef.current);
        outputRafRef.current = null;
      }
      if (abortRef.current === controller) {
        abortRef.current = null;
        setWorkflowRunning(false);
      }
    }
  };

  const stopWorkflow = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setWorkflowRunning(false);
    workflow.nodes.forEach((node) => {
      if (node.status === "running") updateWorkflowNode(node.id, { status: "idle" });
    });
    appendWorkflowLog({ title: "工作流已取消", detail: "已中止上游模型请求", time: "刚刚", type: "warning" });
    pushToast("已停止工作流", "上游模型请求已取消", "neutral");
  };

  return (
    <div className="view workflow-view">
      <PageHeader
        eyebrow="MULTI-AGENT WORKFLOW"
        title={workflow.name}
        subtitle="自然语言生成可执行工作流，真实多智能体 SSE 事件驱动节点状态。"
        actions={
          <>
            <button
              className="secondary-button"
              type="button"
              onClick={resetWorkflow}
              disabled={workflow.running}
            >
              <Icon name="rotate-ccw" size={16} /> 重置
            </button>
            <button
              className="secondary-button"
              type="button"
              data-action="generate-workflow"
              onClick={generatePlan}
              disabled={planning || workflow.running}
            >
              <Icon name={planning ? "loader-circle" : "sparkles"} size={16} />
              {planning ? "生成中…" : "AI 生成工作流"}
            </button>
            {workflow.running ? (
              <button
                className="secondary-button"
                type="button"
                data-action="stop-workflow"
                onClick={stopWorkflow}
              >
                <Icon name="circle-stop" size={16} /> 停止执行
              </button>
            ) : (
              <button
                className="primary-button run-button"
                type="button"
                data-action="run-workflow"
                onClick={() => void runWorkflow()}
              >
                <Icon name="play" size={16} /> 运行工作流
              </button>
            )}
          </>
        }
      />

      <div className="workflow-goal-bar panel">
        <div className="workflow-goal-copy">
          <span className="section-kicker">NATURAL LANGUAGE TO WORKFLOW</span>
          <strong>用一句话描述目标，AI 自动生成节点并真实执行</strong>
        </div>
        <div className="workflow-goal-form">
          <input
            value={workflow.goal}
            onChange={(event) => setWorkflowGoal(event.target.value)}
            placeholder="例如：生成本周产品运营周报，汇总活跃、激活、留存与渠道数据"
            aria-label="工作流目标"
            disabled={workflow.running}
          />
          <button
            className="secondary-button"
            type="button"
            onClick={generatePlan}
            disabled={planning || workflow.running}
          >
            <Icon name="sparkles" size={16} /> 生成节点
          </button>
        </div>
      </div>

      <div className="workflow-shell">
        <div className="workflow-subtoolbar">
          <div className="workflow-tabs">
            <button className="active" type="button">
              编排画布
            </button>
            <span className="trace-badge">
              <Icon name="users" size={13} /> 真实 SSE · 多角色协作
            </span>
          </div>
          <div className="canvas-tools">
            <StatusBadge
              label={workflow.running ? "运行中" : workflow.mode === "llm" ? "LLM 模式" : "演示模式"}
              tone={workflow.running ? "running" : workflow.mode === "llm" ? "ready" : "warning"}
            />
          </div>
        </div>

        <div className="workflow-workspace">
          <div className="canvas-wrap">
            <div className="canvas-info">
              <span>
                <span className="canvas-dot" /> Agent Flow · {workflow.nodes.length} 个节点
              </span>
              <span>自然语言目标 → 可执行工作流 → 真实 SSE 执行</span>
            </div>
            <div className="canvas-scroll">
              <div className="canvas-stage" style={{ width: stageWidth + "px", height: "520px" }}>
                <svg
                  className="canvas-edges"
                  viewBox={"0 0 " + stageWidth + " 520"}
                  preserveAspectRatio="none"
                  aria-hidden="true"
                >
                  {nodes.slice(0, -1).map((node, index) => {
                    const target = nodes[index + 1];
                    const active = node.status === "done" || node.status === "running";
                    return (
                      <path
                        key={node.id + "-edge"}
                        className={active ? "active" : ""}
                        d={edgePath(node, target)}
                      />
                    );
                  })}
                </svg>
                {nodes.map((node) => (
                  <div
                    className={
                      "flow-node type-" +
                      node.type +
                      " status-" +
                      node.status +
                      (workflow.selectedNodeId === node.id ? " selected" : "")
                    }
                    key={node.id}
                    style={{ left: node.x + "px", top: node.y + "px" }}
                    onClick={() => setSelectedWorkflowNode(node.id)}
                  >
                    <span className="node-port input" />
                    <button className="flow-node-main" type="button">
                      <span className="node-top">
                        <span className="node-icon">
                          <Icon
                            name={
                              node.icon ||
                              (node.role === "researcher"
                                ? "database"
                                : node.role === "reviewer"
                                  ? "shield-check"
                                  : "brain")
                            }
                            size={17}
                          />
                        </span>
                        <span className="node-index">{node.index}</span>
                        <span className="node-status">
                          {node.status === "running" ? (
                            <span className="spinner" />
                          ) : node.status === "done" ? (
                            <Icon name="check" size={14} />
                          ) : (
                            <Icon name="more-horizontal" size={14} />
                          )}
                        </span>
                      </span>
                      <strong>{node.title}</strong>
                      <small>{node.description}</small>
                    </button>
                    <span className="node-port output" />
                  </div>
                ))}
                <div className="canvas-note">
                  <Icon name="sparkles" size={16} />
                  <span>节点会由真实多智能体事件驱动：plan / trace / handoff / review / delta / done</span>
                </div>
              </div>
            </div>
          </div>

          <aside className="node-inspector">
            <div className="inspector-head">
              <div>
                <span className="section-kicker">NODE INSPECTOR</span>
                <h2>节点设置</h2>
              </div>
            </div>
            {selected ? (
              <>
                <div className="inspector-node-type">
                  <span className="node-icon">
                    <Icon name={selected.icon || "brain"} size={18} />
                  </span>
                  <div>
                    <strong>{selected.role}</strong>
                    <small>
                      {selected.index} · {selected.type}
                    </small>
                  </div>
                  <StatusBadge
                    label={
                      selected.status === "running"
                        ? "运行中"
                        : selected.status === "done"
                          ? "已完成"
                          : "已配置"
                    }
                    tone={
                      selected.status === "running"
                        ? "running"
                        : selected.status === "done"
                          ? "ready"
                          : "warning"
                    }
                  />
                </div>
                <div className="inspector-form">
                  <label>
                    <span>节点名称</span>
                    <input
                      type="text"
                      value={selected.title}
                      onChange={(event) => updateWorkflowNode(selected.id, { title: event.target.value })}
                    />
                  </label>
                  <label>
                    <span>配置说明</span>
                    <textarea
                      rows={3}
                      value={selected.description}
                      onChange={(event) =>
                        updateWorkflowNode(selected.id, { description: event.target.value })
                      }
                    />
                  </label>
                </div>
              </>
            ) : null}

            {liveOutput ? (
              <div className="live-output">
                <div className="inspector-log-head">
                  <span>实时输出</span>
                  <span>{liveOutput.length} 字</span>
                </div>
                <pre>{liveOutput.slice(-600)}</pre>
              </div>
            ) : null}

            <div className="inspector-log">
              <div className="inspector-log-head">
                <span>最近运行日志</span>
                <span>{workflow.logs.length} 条</span>
              </div>
              {workflow.logs.length ? (
                workflow.logs
                  .slice(-6)
                  .reverse()
                  .map((log, index) => (
                    <div className="inspector-log-row" key={log.title + index}>
                      <span className={"log-dot " + (log.type || "info")} />
                      <div>
                        <strong>{log.title}</strong>
                        <small>{log.detail}</small>
                      </div>
                      <span>{log.time}</span>
                    </div>
                  ))
              ) : (
                <div className="inspector-empty">
                  <Icon name="terminal" size={20} />
                  <span>运行工作流后可查看真实事件日志</span>
                </div>
              )}
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
