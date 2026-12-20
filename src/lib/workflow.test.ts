import { describe, expect, it } from "vitest";
import { findWorkflowNodeForEvent, workflowLogForEvent, workflowRoleForEvent } from "./workflow";
import type { WorkflowNode } from "../types";

const nodes: WorkflowNode[] = [
  { id: "trigger", role: "trigger", type: "trigger", index: "01", title: "触发", description: "", status: "idle" },
  { id: "planner", role: "planner", type: "agent", index: "02", title: "规划", description: "", status: "idle" },
  { id: "researcher", role: "researcher", type: "tool", index: "03", title: "检索", description: "", status: "idle" },
  { id: "reviewer", role: "reviewer", type: "condition", index: "04", title: "审查", description: "", status: "idle" },
  { id: "writer", role: "writer", type: "agent", index: "05", title: "写作", description: "", status: "idle" },
  { id: "notify", role: "notify", type: "tool", index: "06", title: "通知", description: "", status: "idle" }
];

describe("workflow event mapping", () => {
  it("maps collaboration events to roles", () => {
    expect(workflowRoleForEvent("plan", [])).toBe("planner");
    expect(workflowRoleForEvent("handoff", { from: "planner", to: "researcher" })).toBe("researcher");
    expect(workflowRoleForEvent("review", { score: 0.9 })).toBe("reviewer");
    expect(workflowRoleForEvent("delta", { text: "x" })).toBe("writer");
  });

  it("finds the matching canvas node", () => {
    expect(findWorkflowNodeForEvent("handoff", { from: "reviewer", to: "writer" }, nodes)?.id).toBe("writer");
  });

  it("builds readable logs", () => {
    const log = workflowLogForEvent("review", { score: 0.91, gaps: [], passed: true });
    expect(log?.title).toContain("Reviewer");
    expect(log?.detail).toContain("0.91");
  });
});
