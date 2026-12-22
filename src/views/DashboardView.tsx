import { useState, type FormEvent } from "react";
import { AGENTS, PROMPT_SUGGESTIONS } from "../data/seed";
import { useAppStore } from "../store/useAppStore";
import type { ViewId } from "../types";
import { Icon } from "../components/Icon";
import { MetricCard } from "../components/MetricCard";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";

interface DashboardViewProps {
  onNavigate: (view: ViewId) => void;
  onPrompt: (prompt: string) => void;
}

const STAT_CARDS: Array<{
  label: string;
  value?: string;
  valueKey?: string;
  fallback?: number;
  hint: string;
  icon: string;
  tone: "mint" | "coral" | "blue" | "violet";
  chart: string;
}> = [
  {
    label: "活跃 Agent",
    value: "4",
    hint: "4 个角色 · 可协作",
    icon: "bot",
    tone: "mint" as const,
    chart: "M2 24 C8 22, 9 14, 16 17 S27 7, 34 11 S43 2, 54 5",
  },
  {
    label: "知识库文档",
    valueKey: "ragDocuments",
    fallback: 26,
    hint: "支持用户文档导入",
    icon: "book-open",
    tone: "coral" as const,
    chart: "M2 25 C10 25, 10 22, 16 22 S23 13, 29 16 S35 10, 40 12 S48 4, 54 7",
  },
  {
    label: "索引分块",
    valueKey: "ragChunks",
    fallback: 47,
    hint: "BM25 + TF-IDF + 本地向量",
    icon: "layers",
    tone: "blue" as const,
    chart: "M2 22 C9 21, 11 17, 17 18 S25 15, 31 16 S40 11, 47 12 S51 7, 54 8",
  },
  {
    label: "MCP 可执行工具",
    valueKey: "mcpTools",
    fallback: 11,
    hint: "JSON-RPC 2.0",
    icon: "webhook",
    tone: "violet" as const,
    chart: "M2 26 C7 24, 11 25, 15 21 S22 22, 27 16 S35 18, 40 11 S49 10, 54 4",
  },
];

const VALUE_CARDS = [
  {
    icon: "lightbulb",
    tone: "mint",
    title: "选题创新",
    text: "面向中文团队的低门槛 Agent 工作台，自然语言即可生成并执行多智能体工作流。",
  },
  {
    icon: "layers",
    tone: "blue",
    title: "技术方案创新",
    text: "BM25 + TF-IDF + 本地向量混合检索、数值冲突检测、证据支撑度核验、流式输出护栏与可验证证据包封存。",
  },
  {
    icon: "git-branch",
    tone: "violet",
    title: "交互模式创新",
    text: "对话、工作流画布、RAG 实验室与多模态入口统一在一个可观测工作台。",
  },
  {
    icon: "heart-handshake",
    tone: "coral",
    title: "社会价值",
    text: "高对比度主题、键盘操作、跳过导航与本地隐私处理，促进 AI 技术普惠。",
  },
  {
    icon: "trending-up",
    tone: "amber",
    title: "商业潜力",
    text: "席位订阅 + 私有化部署 + 自动化用量增值，ROI 测算参数完全公开。",
  },
];

export function DashboardView({ onNavigate, onPrompt }: DashboardViewProps) {
  const health = useAppStore((state) => state.health);
  const runs = useAppStore((state) => state.runs);
  const tasks = useAppStore((state) => state.tasks);
  const conversations = useAppStore((state) => state.conversations);
  const [prompt, setPrompt] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const value = prompt.trim();
    if (!value) return;
    setPrompt("");
    onPrompt(value);
  };

  return (
    <div className="view dashboard-view">
      <PageHeader
        eyebrow="LIVE WORKSPACE · REACT + TYPESCRIPT"
        title="上午好，林默"
        subtitle={
          <>
            你的 Agent 团队已接入 <strong>{health?.ragDocuments ?? 20} 篇知识文档</strong>，当前模式：
            <strong>{health?.mode === "llm" ? "真实大模型" : "本地演示 + 真实 API 能力"}</strong>。
          </>
        }
        actions={
          <>
            <button className="secondary-button" type="button" onClick={() => onNavigate("runs")}>
              <Icon name="activity" size={16} />
              查看运行报告
            </button>
            <button className="primary-button" type="button" onClick={() => onNavigate("workflow")}>
              <Icon name="workflow" size={16} />
              新建工作流
            </button>
          </>
        }
      />

      <section className="command-deck" aria-label="Agent 任务输入">
        <div className="command-grid-pattern" />
        <div className="command-deck-head">
          <div className="command-agent">
            <span className="command-avatar">
              <Icon name="sparkles" size={22} />
            </span>
            <div>
              <span className="command-overline">
                <i /> NEXA Agent 已就绪
              </span>
              <h2>今天，交给 Agent 做什么？</h2>
            </div>
          </div>
          <div className="command-capabilities">
            <span>
              <i>01</i> 自主规划
            </span>
            <span>
              <i>02</i> 混合 RAG
            </span>
            <span>
              <i>03</i> 四角色协作
            </span>
          </div>
        </div>
        <form className="command-form" onSubmit={submit}>
          <span className="command-input-icon">
            <Icon name="sparkles" size={18} />
          </span>
          <input
            value={prompt}
            onChange={(event) => setPrompt(event.target.value)}
            placeholder="描述目标，Agent 会自动拆解任务、检索证据并交付结果…"
            aria-label="任务描述"
          />
          <button className="command-submit" type="submit" aria-label="开始执行">
            <Icon name="arrow-up" size={18} />
          </button>
        </form>
        <div className="prompt-suggestions">
          <span className="suggestion-label">试试</span>
          {PROMPT_SUGGESTIONS.map((suggestion) => (
            <button key={suggestion} type="button" onClick={() => onPrompt(suggestion)}>
              {suggestion.slice(0, 14)}
            </button>
          ))}
        </div>
      </section>

      <div className="stats-grid">
        {STAT_CARDS.map((stat) => {
          const value = stat.valueKey
            ? String(
                (health as unknown as Record<string, unknown> | null)?.[stat.valueKey] ?? stat.fallback ?? "",
              )
            : stat.value;
          return (
            <article className="stat-card" key={stat.label}>
              <div className="stat-top">
                <span className={"stat-icon " + stat.tone}>
                  <Icon name={stat.icon} size={18} />
                </span>
                <svg className="stat-spark" viewBox="0 0 56 30" aria-hidden="true">
                  <path d={stat.chart} />
                </svg>
              </div>
              <div className="stat-value">{value}</div>
              <div className="stat-meta">
                <span>{stat.label}</span>
                <small>{stat.hint}</small>
              </div>
            </article>
          );
        })}
      </div>

      <section className="value-strip" aria-label="项目价值与创新">
        <div className="value-strip-head">
          <span className="section-kicker">WHY NEXA</span>
          <h2>为什么是 NEXA</h2>
          <p>把大模型能力转化为非技术团队也能直接使用的生产力。</p>
        </div>
        <div className="value-grid">
          {VALUE_CARDS.map((card) => (
            <article className="value-card" key={card.title}>
              <span className={"value-icon " + card.tone}>
                <Icon name={card.icon} size={18} />
              </span>
              <strong>{card.title}</strong>
              <small>{card.text}</small>
            </article>
          ))}
        </div>
      </section>

      <div className="dashboard-columns">
        <section className="panel agent-team-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">AGENT TEAM</span>
              <h2>智能体团队</h2>
            </div>
            <button className="text-button" type="button" onClick={() => onNavigate("chat")}>
              打开对话 <Icon name="arrow-right" size={14} />
            </button>
          </div>
          <div className="agent-cards">
            {AGENTS.map((agent) => (
              <button
                className="agent-card"
                type="button"
                key={agent.id}
                onClick={() => onPrompt("以「" + agent.name + "」身份分析本周业务进展并给出行动建议")}
              >
                <span className={"agent-icon " + agent.tone}>
                  <Icon name={agent.icon} size={18} />
                </span>
                <span className="agent-main">
                  <span className="agent-name-row">
                    <strong>{agent.name}</strong>
                    <StatusBadge label={agent.status === "running" ? "运行中" : "就绪"} tone={agent.status} />
                  </span>
                  <small>{agent.description}</small>
                </span>
                <Icon name="arrow-right" size={16} />
              </button>
            ))}
          </div>
        </section>

        <section className="panel live-run-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">LIVE ACTIVITY</span>
              <h2>最近动态</h2>
            </div>
            <button className="text-button" type="button" onClick={() => onNavigate("tasks")}>
              任务中心 <Icon name="arrow-right" size={14} />
            </button>
          </div>
          <div className="live-activity-list">
            {tasks.slice(0, 3).map((task) => (
              <div className="live-activity-row" key={task.id}>
                <span className={"agent-icon " + task.tone}>
                  <Icon name={task.icon} size={16} />
                </span>
                <div>
                  <strong>{task.title}</strong>
                  <small>
                    {task.agent} · {task.due}
                  </small>
                </div>
                <StatusBadge
                  label={task.column === "done" ? "已完成" : task.column === "review" ? "待审核" : "进行中"}
                  tone={task.column === "done" ? "ready" : task.column === "review" ? "warning" : "running"}
                />
              </div>
            ))}
          </div>
          <div className="dashboard-mini-stats">
            <MetricCard
              label="会话数"
              value={conversations.length}
              hint="支持本地持久化"
              icon="message-square"
              tone="blue"
            />
            <MetricCard
              label="运行记录"
              value={runs.length}
              hint="含执行步骤与模式"
              icon="activity"
              tone="violet"
            />
          </div>
        </section>
      </div>
    </div>
  );
}
