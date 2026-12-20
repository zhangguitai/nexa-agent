import { useCallback, useEffect, useMemo, useState } from "react";
import { decideApproval, listApprovals, listRuntimeTasks, updateRuntimeTask } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import { useToastStore } from "../store/useToastStore";
import type { ApprovalAction, TaskColumn, TaskItem } from "../types";
import { Icon } from "../components/Icon";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";

const COLUMNS: Array<{ key: TaskColumn; title: string; dot: string }> = [
  { key: "backlog", title: "待处理", dot: "neutral" },
  { key: "doing", title: "进行中", dot: "mint" },
  { key: "review", title: "等待审核", dot: "amber" },
  { key: "done", title: "已完成", dot: "blue" },
];

export function TasksView() {
  const localTasks = useAppStore((state) => state.tasks);
  const setTaskColumn = useAppStore((state) => state.setTaskColumn);
  const pushToast = useToastStore((state) => state.push);
  const [runtimeTasks, setRuntimeTasks] = useState<TaskItem[]>([]);
  const [approvals, setApprovals] = useState<ApprovalAction[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [filter, setFilter] = useState<"all" | TaskColumn>("all");

  const refresh = useCallback(async () => {
    setSyncing(true);
    try {
      const [taskResult, approvalResult] = await Promise.all([listRuntimeTasks(), listApprovals()]);
      setRuntimeTasks(taskResult.tasks);
      setApprovals(approvalResult.approvals);
    } catch {
      // 离线演示仍可使用本地 Zustand 任务。
      setRuntimeTasks([]);
      setApprovals([]);
    } finally {
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const tasks = useMemo(() => {
    const runtimeIds = new Set(runtimeTasks.map((task) => task.id));
    return [...runtimeTasks, ...localTasks.filter((task) => !runtimeIds.has(task.id))];
  }, [localTasks, runtimeTasks]);

  const visibleColumns = useMemo(
    () => (filter === "all" ? COLUMNS : COLUMNS.filter((column) => column.key === filter)),
    [filter],
  );
  const counts = useMemo(
    () =>
      COLUMNS.reduce<Record<TaskColumn, number>>(
        (acc, column) => {
          acc[column.key] = tasks.filter((task) => task.column === column.key).length;
          return acc;
        },
        { backlog: 0, doing: 0, review: 0, done: 0 },
      ),
    [tasks],
  );
  const pendingApprovals = approvals.filter((item) => item.status === "pending");

  const advance = async (task: TaskItem) => {
    const next: TaskColumn | null =
      task.column === "backlog"
        ? "doing"
        : task.column === "doing"
          ? "review"
          : task.column === "review"
            ? "done"
            : null;
    if (!next) return;
    if (runtimeTasks.some((item) => item.id === task.id)) {
      try {
        await updateRuntimeTask(task.id, { column: next });
        await refresh();
        pushToast(
          "任务状态已更新",
          `${task.id} 已进入${COLUMNS.find((item) => item.key === next)?.title || next}`,
          "success",
        );
      } catch (error) {
        pushToast("状态更新失败", error instanceof Error ? error.message : "未知错误", "warning");
      }
      return;
    }
    setTaskColumn(task.id, next);
  };

  const reviewApproval = async (approval: ApprovalAction, decision: "approved" | "rejected") => {
    try {
      const result = await decideApproval(approval.id, decision);
      await refresh();
      pushToast(
        decision === "approved" ? "审批已通过" : "审批已驳回",
        result.approval.delivery === "approved_pending_adapter"
          ? "当前未配置外部通知适配器，已进入待发送队列并写入审计"
          : `动作 ${approval.id} 已写入审计日志`,
        decision === "approved" ? "success" : "neutral",
      );
    } catch (error) {
      pushToast("审批失败", error instanceof Error ? error.message : "未知错误", "warning");
    }
  };

  return (
    <div className="view tasks-view">
      <PageHeader
        eyebrow="TASK ORCHESTRATION"
        title="任务中心"
        subtitle="Agent 的写操作真实落盘到服务端，关键动作必须经过人工审批并留下审计记录。"
        actions={
          <button className="primary-button" type="button" onClick={() => setFilter("all")}>
            <Icon name="layout-dashboard" size={16} />
            全部任务
          </button>
        }
      />

      <div className="task-summary-strip">
        <div className="task-summary-main">
          <span className="summary-icon">
            <Icon name="zap" size={20} />
          </span>
          <div>
            <strong>
              当前任务 {tasks.length} 项，待审核 {counts.review} 项
            </strong>
            <span>
              {syncing
                ? "正在同步服务端持久化状态…"
                : `服务端动作 ${runtimeTasks.length} 项 · 待审批通知 ${pendingApprovals.length} 项 · 全过程可追溯`}
            </span>
          </div>
        </div>
        <div className="task-summary-metrics">
          <span>
            <small>待处理</small>
            <strong>{counts.backlog}</strong>
          </span>
          <span>
            <small>进行中</small>
            <strong>{counts.doing}</strong>
          </span>
          <span>
            <small>待审核</small>
            <strong>{counts.review}</strong>
          </span>
          <span>
            <small>已完成</small>
            <strong>{counts.done}</strong>
          </span>
        </div>
      </div>

      {approvals.length ? (
        <section className="panel approval-center" aria-label="Agent 动作审批">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">HUMAN IN THE LOOP</span>
              <h2>Agent 动作审批中心</h2>
            </div>
            <span className="trace-badge">真实持久化 · 审批前不执行外部副作用</span>
          </div>
          <div className="approval-list">
            {approvals.slice(0, 6).map((approval) => (
              <article className={"approval-item " + approval.status} key={approval.id}>
                <span className="approval-icon">
                  <Icon name={approval.type === "notification" ? "send" : "list-checks"} size={17} />
                </span>
                <div className="approval-copy">
                  <strong>
                    {approval.channel} · {approval.summary.slice(0, 90)}
                  </strong>
                  <small>
                    {approval.id} · 发起方 {approval.requestedBy} ·{" "}
                    {approval.status === "pending"
                      ? "等待人工审核"
                      : approval.status === "approved"
                        ? "审批通过"
                        : "已驳回"}
                  </small>
                </div>
                {approval.status === "pending" ? (
                  <div className="approval-actions">
                    <button
                      className="text-button danger"
                      type="button"
                      onClick={() => void reviewApproval(approval, "rejected")}
                    >
                      驳回
                    </button>
                    <button
                      className="primary-button compact"
                      type="button"
                      onClick={() => void reviewApproval(approval, "approved")}
                    >
                      通过审批
                    </button>
                  </div>
                ) : (
                  <StatusBadge
                    label={approval.status === "approved" ? "已通过" : "已驳回"}
                    tone={approval.status === "approved" ? "ready" : "warning"}
                  />
                )}
              </article>
            ))}
          </div>
        </section>
      ) : null}

      <div className="task-toolbar">
        <div className="segmented-filter">
          {(
            [
              ["all", "全部任务"],
              ["backlog", "待处理"],
              ["doing", "进行中"],
              ["review", "待审核"],
              ["done", "已完成"],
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
        <div className="task-toolbar-actions">
          <span className="trace-badge">
            <Icon name="shield-check" size={13} /> 人工审核闭环
          </span>
        </div>
      </div>

      <div className={"kanban-board" + (visibleColumns.length === 1 ? " single-column" : "")}>
        {visibleColumns.map((column) => (
          <section className="kanban-column" key={column.key}>
            <div className="kanban-head">
              <div>
                <i className={column.dot} />
                <strong>{column.title}</strong>
                <span>{counts[column.key]}</span>
              </div>
            </div>
            <div className="kanban-cards">
              {tasks
                .filter((task) => task.column === column.key)
                .map((task) => (
                  <article className="task-card" key={task.id}>
                    <div className="task-card-top">
                      <span className={"task-agent-icon " + task.tone}>
                        <Icon name={task.icon} size={16} />
                      </span>
                      <span className="task-code">{task.id}</span>
                      <StatusBadge
                        label={
                          task.column === "done" ? "已完成" : task.column === "review" ? "待审核" : "执行中"
                        }
                        tone={
                          task.column === "done" ? "ready" : task.column === "review" ? "warning" : "running"
                        }
                      />
                    </div>
                    <h3>{task.title}</h3>
                    <p>{task.description}</p>
                    <div className="task-progress">
                      <span style={{ width: task.progress + "%" }} />
                    </div>
                    <div className="task-card-footer">
                      <span className="task-owner">
                        <span className="avatar avatar-lin">{task.owner.slice(0, 1)}</span>
                        {task.owner}
                      </span>
                      <span className="task-action">
                        {task.due}
                        {task.column !== "done" ? (
                          <button className="text-button" type="button" onClick={() => void advance(task)}>
                            {task.column === "review"
                              ? "通过审核"
                              : task.column === "doing"
                                ? "提交审核"
                                : "开始执行"}
                          </button>
                        ) : null}
                      </span>
                    </div>
                  </article>
                ))}
              {column.key === "backlog" ? (
                <div className="add-task-card">
                  <Icon name="plus" size={16} />
                  在「智能对话」中发起新任务后可在这里追踪
                </div>
              ) : null}
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}
