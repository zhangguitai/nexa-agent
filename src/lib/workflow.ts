import type { SSEFrame, WorkflowLog, WorkflowNode } from "../types";

export function workflowRoleForEvent(eventName: string, data: any): string | null {
  if (eventName === "meta") return "trigger";
  if (eventName === "plan") return "planner";
  if (eventName === "review") return "reviewer";
  if (eventName === "note" || eventName === "sources") return "researcher";
  if (eventName === "delta") return "writer";
  if (eventName === "done") return "notify";
  if (eventName === "error") return null;

  if (eventName === "trace") {
    const name = String(data?.name || "");
    if (name === "safety_guard") return "trigger";
    if (/knowledge|search|metrics|kb_|funnel/i.test(name)) return "researcher";
    return null;
  }

  if (eventName === "handoff") {
    const from = String(data?.from || "").toLowerCase();
    const to = String(data?.to || "").toLowerCase();
    if (to === "planner" || from === "user") return "planner";
    if (to === "researcher" || from === "planner") return "researcher";
    if (to === "reviewer" || from === "researcher") return "reviewer";
    if (to === "writer" || from === "reviewer") return "writer";
    if (to === "user" || from === "writer") return "notify";
  }
  return null;
}

export function findWorkflowNodeForEvent(
  eventName: string,
  data: any,
  nodes: WorkflowNode[],
): WorkflowNode | null {
  const role = workflowRoleForEvent(eventName, data);
  if (!role) return null;
  return nodes.find((node) => node.role === role) ?? nodes.find((node) => node.id === role) ?? null;
}

export function workflowLogForEvent(
  eventName: string,
  data: any,
): Omit<WorkflowLog, "time"> | null {
  if (eventName === "meta") {
    return {
      title: "任务已提交",
      detail: data?.mode === "llm" ? "真实模型 " + (data.model || "") + " · 多智能体协作" : "本地演示模式 · 多智能体协作",
      type: "info",
    };
  }
  if (eventName === "plan") {
    const steps = Array.isArray(data) ? data : [];
    return { title: "Planner 完成规划", detail: steps.length + " 个执行步骤", type: "success" };
  }
  if (eventName === "trace") {
    return {
      title: data?.label || "工具执行",
      detail: data?.detail || "已完成",
      type: data?.status === "error" ? "warning" : "success",
    };
  }
  if (eventName === "handoff") {
    return {
      title: String(data?.from || "agent") + " -> " + String(data?.to || "agent"),
      detail: String(data?.task || data?.output || "角色交接"),
      type: "info",
    };
  }
  if (eventName === "review") {
    return {
      title: "Reviewer 审查完成",
      detail: "评分 " + Number(data?.score ?? 0).toFixed(2) + " · " + (data?.gaps?.length ?? 0) + " 个待补充项",
      type: data?.passed === false ? "warning" : "success",
    };
  }
  if (eventName === "sources") {
    return { title: "证据汇总", detail: (Array.isArray(data) ? data.length : 0) + " 个来源", type: "info" };
  }
  return null;
}

export function buildWorkflowGoal(name: string, nodes: WorkflowNode[]): string {
  const steps = nodes.map((node) => node.title + "（" + node.description + "）").join("；");
  return "围绕「" + name + "」完成以下流程：" + steps + "。请输出结构化交付物，并注明关键依据、风险与下一步。";
}

export function parseWorkflowEvents(frames: SSEFrame[]): SSEFrame[] {
  return frames.filter((frame) => Boolean(frame.event));
}
