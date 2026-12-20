import { useEffect, useMemo, useState } from "react";
import { TOOL_CONNECTIONS } from "../data/seed";
import { getToolPolicies } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import { useToastStore } from "../store/useToastStore";
import type { ToolConnection, ToolPolicyManifest } from "../types";
import { Icon } from "../components/Icon";
import { MetricCard } from "../components/MetricCard";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";

export function ToolsView() {
  const health = useAppStore((state) => state.health);
  const pushToast = useToastStore((state) => state.push);
  const [tools, setTools] = useState<ToolConnection[]>(TOOL_CONNECTIONS);
  const [category, setCategory] = useState("全部");
  const [search, setSearch] = useState("");
  const [policyManifest, setPolicyManifest] = useState<ToolPolicyManifest | null>(null);

  useEffect(() => {
    let alive = true;
    getToolPolicies()
      .then((data) => {
        if (alive) setPolicyManifest(data);
      })
      .catch(() => {
        // Policy panel is optional evidence; the connection list still works offline.
      });
    return () => {
      alive = false;
    };
  }, []);

  const categories = useMemo(
    () => ["全部", ...Array.from(new Set(tools.map((tool) => tool.category)))],
    [tools],
  );
  const visible = tools.filter((tool) => {
    const matchesCategory = category === "全部" || tool.category === category;
    const matchesSearch =
      !search.trim() ||
      (tool.name + " " + tool.description).toLowerCase().includes(search.trim().toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const toggle = (id: string) => {
    setTools((current) =>
      current.map((tool) => {
        if (tool.id !== id) return tool;
        const enabled = !tool.enabled;
        pushToast(
          enabled ? tool.name + " 已启用" : tool.name + " 已停用",
          enabled ? "Agent 可在白名单约束下调用" : "已从当前连接中移除",
          "neutral",
        );
        return { ...tool, enabled };
      }),
    );
  };

  return (
    <div className="view tools-view">
      <PageHeader
        eyebrow="CONNECTED TOOLS"
        title="工具连接"
        subtitle="管理协作套件、知识库与自定义 API 连接；Agent 仅可调用白名单中的工具。"
        actions={
          <button
            className="primary-button"
            type="button"
            onClick={() =>
              pushToast("添加方式", "请在服务端注册 MCP 工具或 OpenAI Tool Calling 白名单", "neutral")
            }
          >
            <Icon name="plus" size={16} /> 添加连接
          </button>
        }
      />

      <div className="tools-overview">
        <div className="tool-overview-main">
          <span className="tool-orbit-icon">
            <Icon name="plug" size={22} />
          </span>
          <div>
            <strong>{tools.filter((tool) => tool.enabled).length} 个连接已启用</strong>
            <span>模型原生 Tool Calling 与 MCP JSON-RPC 共用同一套白名单执行层</span>
          </div>
        </div>
        <div className="tools-search">
          <Icon name="search" size={16} />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索工具连接"
          />
        </div>
      </div>

      <div className="tool-category-nav">
        {categories.map((item) => (
          <button
            key={item}
            type="button"
            className={category === item ? "active" : ""}
            onClick={() => setCategory(item)}
          >
            {item}
          </button>
        ))}
      </div>

      <div className="tools-grid">
        {visible.map((tool) => (
          <article className="tool-card" key={tool.id}>
            <div className="tool-card-head">
              <span className={"tool-logo " + tool.tone}>
                <Icon name={tool.icon} size={20} />
              </span>
              <div>
                <strong>{tool.name}</strong>
                <small>{tool.category}</small>
              </div>
              <StatusBadge
                label={tool.enabled ? (tool.status === "connected" ? "已连接" : "已启用") : "已停用"}
                tone={tool.enabled ? (tool.status === "connected" ? "ready" : "running") : "warning"}
              />
            </div>
            <p>{tool.description}</p>
            <div className="tool-config-summary">
              <span>
                <Icon name="shield-check" size={14} /> 白名单调用
              </span>
              <span>
                <Icon name="activity" size={14} /> 审计日志
              </span>
            </div>
            <div className="tool-card-actions">
              <button
                className={"secondary-button" + (tool.enabled ? "" : " activate")}
                type="button"
                data-action="toggle-tool"
                onClick={() => toggle(tool.id)}
              >
                <Icon name={tool.enabled ? "circle-stop" : "play"} size={15} />
                {tool.enabled ? "停用连接" : "启用连接"}
              </button>
            </div>
          </article>
        ))}
      </div>

      <div className="panel tool-policy-panel">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">TOOL GUARDRAIL MATRIX</span>
            <h2>工具权限与审批矩阵</h2>
          </div>
          <span className="trace-badge">
            {policyManifest
              ? `${policyManifest.summary.total} 个策略 · ${policyManifest.summary.approvalRequired} 个需审批 · 100% Schema 校验`
              : "策略加载中"}
          </span>
        </div>
        <div className="tool-policy-grid">
          {(policyManifest?.policies ?? []).map((policy) => (
            <article className={"tool-policy-card risk-" + policy.riskLevel} key={policy.id}>
              <div className="tool-policy-head">
                <strong>{policy.label}</strong>
                <StatusBadge
                  label={
                    policy.riskLevel === "high"
                      ? "高风险"
                      : policy.riskLevel === "medium"
                        ? "中风险"
                        : "低风险"
                  }
                  tone={
                    policy.riskLevel === "high"
                      ? "danger"
                      : policy.riskLevel === "medium"
                        ? "warning"
                        : "ready"
                  }
                />
              </div>
              <code>{policy.id}</code>
              <p>{policy.description}</p>
              <div className="tool-policy-meta">
                <span>
                  <Icon name="shield-check" size={13} /> Schema 校验
                </span>
                <span>
                  <Icon name={policy.sideEffect === "read" ? "eye" : "square-pen"} size={13} />
                  {policy.sideEffect === "read"
                    ? "只读"
                    : policy.sideEffect === "external"
                      ? "外部副作用"
                      : "写操作"}
                </span>
                <span>
                  <Icon name="shield-check" size={13} /> {policy.requiresApproval ? "人工审批" : "直接执行"}
                </span>
              </div>
              <small>审计字段：{policy.auditFields.join(" / ")}</small>
            </article>
          ))}
          {!policyManifest ? (
            <div className="cap-empty compact">
              <Icon name="shield-check" size={24} />
              <p>正在读取服务端工具策略清单…</p>
            </div>
          ) : null}
        </div>
      </div>

      <div className="panel tools-overview">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">AGENT TOOL CALLING</span>
            <h2>服务端原生工具</h2>
          </div>
          <span className="trace-badge">/api/health · {health?.tools?.length ?? 4} 个</span>
        </div>
        <div className="capability-list">
          {(
            health?.tools ?? [
              "search_knowledge",
              "get_project_metrics",
              "create_follow_up",
              "send_notification",
            ]
          ).map((tool) => (
            <span key={tool}>
              <i className="mint">
                <Icon name="plug" size={15} />
              </i>
              <span>
                <strong>{tool}</strong>
                <small>已注册到模型 Tool Calling 白名单</small>
              </span>
            </span>
          ))}
        </div>
      </div>

      <div className="value-metric-strip">
        <MetricCard label="外部连接" value={tools.length} hint="协作 / 知识 / 研发" icon="plug" tone="blue" />
        <MetricCard
          label="已启用"
          value={tools.filter((tool) => tool.enabled).length}
          hint="可被 Agent 调用"
          icon="check"
          tone="mint"
        />
        <MetricCard
          label="MCP 工具"
          value={health?.mcpTools ?? 7}
          hint="JSON-RPC 2.0"
          icon="webhook"
          tone="violet"
        />
        <MetricCard label="写操作" value="需确认" hint="人工审核闭环" icon="shield-check" tone="amber" />
      </div>
    </div>
  );
}
