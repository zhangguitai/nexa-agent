import { useEffect, useState, type ReactNode } from "react";
import { useAppStore } from "../store/useAppStore";
import type { ViewId } from "../types";
import { CommandPalette } from "./CommandPalette";
import { Icon } from "./Icon";
import { ModelConfigModal } from "./ModelConfigModal";

interface AppShellProps {
  activeView: ViewId;
  onNavigate: (view: ViewId) => void;
  onPrompt: (prompt: string) => void;
  onPrefetch?: (view: ViewId) => void;
  children: ReactNode;
}

const NAV_GROUPS: Array<{
  label?: string;
  items: Array<{ view: ViewId; label: string; icon: string; badge?: string; count?: number; dot?: boolean }>;
}> = [
  {
    label: "工作空间",
    items: [
      { view: "dashboard", label: "工作台", icon: "layout-dashboard" },
      { view: "chat", label: "智能对话", icon: "message-square" },
      { view: "tasks", label: "任务中心", icon: "list-checks" },
      { view: "workflow", label: "工作流", icon: "workflow", dot: true },
    ],
  },
  {
    label: "AI 核心能力",
    items: [
      { view: "raglab", label: "RAG 实验室", icon: "layers", badge: "NEW" },
      { view: "multimodal", label: "多模态创作", icon: "wand-sparkles" },
      { view: "safety", label: "安全护栏", icon: "shield-check" },
      { view: "mcp", label: "MCP 集成", icon: "webhook" },
    ],
  },
  {
    label: "知识与管理",
    items: [
      { view: "knowledge", label: "知识库", icon: "book-open" },
      { view: "tools", label: "工具连接", icon: "plug" },
      { view: "runs", label: "运行记录", icon: "activity" },
      { view: "value", label: "价值论证", icon: "heart-handshake" },
    ],
  },
];

const VIEW_TITLES: Record<ViewId, string> = {
  dashboard: "工作台",
  chat: "智能对话",
  tasks: "任务中心",
  workflow: "工作流",
  raglab: "RAG 实验室",
  multimodal: "多模态创作",
  safety: "安全护栏",
  mcp: "MCP 集成",
  knowledge: "知识库",
  tools: "工具连接",
  runs: "运行记录",
  value: "价值论证",
};

export function AppShell({ activeView, onNavigate, onPrompt, onPrefetch, children }: AppShellProps) {
  const theme = useAppStore((state) => state.theme);
  const cycleTheme = useAppStore((state) => state.cycleTheme);
  const health = useAppStore((state) => state.health);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);
  const [modelOpen, setModelOpen] = useState(false);
  const [notificationOpen, setNotificationOpen] = useState(false);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.body.classList.toggle("nav-open", sidebarOpen);
    try {
      localStorage.setItem("nexa-theme", theme);
    } catch {
      // Ignore storage failures in privacy mode.
    }
  }, [theme, sidebarOpen]);

  useEffect(() => {
    const main = document.getElementById("appMain");
    if (main) main.scrollTop = 0;
  }, [activeView]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setCommandOpen(true);
        setNotificationOpen(false);
      } else if (event.key === "Escape") {
        setSidebarOpen(false);
        setNotificationOpen(false);
        setCommandOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const navigate = (view: ViewId) => {
    onNavigate(view);
    setSidebarOpen(false);
    setNotificationOpen(false);
  };

  const themeIcon = theme === "dark" ? "sun" : theme === "high-contrast" ? "contrast" : "moon";
  const themeTitle =
    theme === "light" ? "切换到深色主题" : theme === "dark" ? "切换到高对比度主题" : "切换到浅色主题";
  const online = health?.ok !== false;

  return (
    <>
      <a className="skip-link" href="#appMain">
        跳到主要内容
      </a>
      <div className="app-shell">
        <aside id="sidebar" className={"sidebar" + (sidebarOpen ? " open" : "")} aria-label="主导航">
          <div className="brand-row">
            <button
              className="brand"
              type="button"
              onClick={() => navigate("dashboard")}
              aria-label="NEXA 工作台"
            >
              <span className="brand-mark" aria-hidden="true">
                <span />
                <span />
              </span>
              <span className="brand-copy">
                <strong>NEXA</strong>
                <small>AGENT WORKSPACE</small>
              </span>
            </button>
            <button
              className="icon-button sidebar-close"
              type="button"
              aria-label="关闭导航"
              onClick={() => setSidebarOpen(false)}
            >
              <Icon name="x" size={18} />
            </button>
          </div>

          <button className="workspace-switcher" type="button" onClick={() => onNavigate("tools")}>
            <span className="workspace-logo">N</span>
            <span className="workspace-copy">
              <strong>星云科技</strong>
              <small>企业工作空间</small>
            </span>
            <Icon name="chevrons-up-down" size={16} />
          </button>

          <button
            className="new-task-button"
            type="button"
            onClick={() => {
              navigate("chat");
              onPrompt("");
            }}
          >
            <Icon name="square-pen" size={18} />
            <span>发起新任务</span>
            <kbd>N</kbd>
          </button>

          <nav className="side-nav">
            {NAV_GROUPS.map((group) => (
              <div key={group.label ?? "group"}>
                {group.label ? (
                  <p className={group.label === "工作空间" ? "nav-label" : "nav-label nav-label-spaced"}>
                    {group.label}
                  </p>
                ) : null}
                {group.items.map((item) => (
                  <button
                    key={item.view}
                    className={"nav-item" + (activeView === item.view ? " active" : "")}
                    type="button"
                    data-view={item.view}
                    aria-current={activeView === item.view ? "page" : undefined}
                    onMouseEnter={() => onPrefetch?.(item.view)}
                    onFocus={() => onPrefetch?.(item.view)}
                    onClick={() => navigate(item.view)}
                  >
                    <Icon name={item.icon} size={18} />
                    <span>{item.label}</span>
                    {item.badge ? <span className="nav-badge new">{item.badge}</span> : null}
                    {item.count ? <span className="nav-count">{item.count}</span> : null}
                    {item.dot ? <span className="nav-dot" /> : null}
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="sidebar-footer">
            <div className="usage-block">
              <div className="usage-heading">
                <span>本月演示额度</span>
                <strong>{health?.ragChunks ? Math.min(100, health.ragChunks + 55) : 68}%</strong>
              </div>
              <div className="usage-bar">
                <span
                  style={{ width: (health?.ragChunks ? Math.min(100, health.ragChunks + 55) : 68) + "%" }}
                />
              </div>
              <small>
                {health?.ragDocuments ?? 20} 篇知识 · {health?.mcpTools ?? 7} 个 MCP 工具
              </small>
            </div>
            <button className="nav-item subtle" type="button" onClick={() => setCommandOpen(true)}>
              <Icon name="circle-help" size={18} />
              <span>帮助与命令</span>
            </button>
            <button className="profile-card" type="button" onClick={() => setModelOpen(true)}>
              <span className="avatar avatar-lin">林</span>
              <span className="profile-copy">
                <strong>林默</strong>
                <small>管理员</small>
              </span>
              <Icon name="chevrons-up-down" size={16} />
            </button>
          </div>
        </aside>

        <div className="workspace-area">
          <header className="topbar">
            <div className="topbar-left">
              <button
                id="mobileMenu"
                className="icon-button mobile-menu"
                type="button"
                aria-label="打开导航"
                onClick={() => setSidebarOpen(true)}
              >
                <Icon name="menu" size={20} />
              </button>
              <div className="breadcrumb">
                <span className="breadcrumb-root">星云科技</span>
                <Icon name="chevron-right" size={14} />
                <strong id="pageBreadcrumb">{VIEW_TITLES[activeView]}</strong>
              </div>
            </div>
            <div className="topbar-actions">
              <span className="system-status">
                <i />
                {online ? (health?.mode === "llm" ? "LLM 服务在线" : "演示环境在线") : "服务状态未知"}
              </span>
              <button className="search-trigger" type="button" onClick={() => setCommandOpen(true)}>
                <Icon name="search" size={16} />
                <span>搜索或提问</span>
                <kbd>Ctrl K</kbd>
              </button>
              <button
                className="icon-button"
                type="button"
                aria-label="模型配置"
                title="模型配置"
                onClick={() => setModelOpen(true)}
              >
                <Icon name="sliders-horizontal" size={18} />
              </button>
              <button
                id="themeToggle"
                className="icon-button theme-toggle"
                type="button"
                aria-label={"当前" + theme + "主题，" + themeTitle}
                title={themeTitle}
                onClick={() => {
                  cycleTheme();
                  setNotificationOpen(false);
                }}
              >
                <Icon name={themeIcon} size={18} />
              </button>
              <button
                className="icon-button notification-trigger"
                type="button"
                aria-label="通知"
                onClick={() => setNotificationOpen((value) => !value)}
              >
                <Icon name="bell" size={18} />
                <i className="notification-dot" />
              </button>
              <span className="topbar-divider" />
              <button
                className="avatar avatar-lin top-avatar"
                type="button"
                onClick={() => setModelOpen(true)}
              >
                林
              </button>
            </div>
          </header>

          {notificationOpen ? (
            <div className="popover notification-popover">
              <div className="popover-head">
                <div>
                  <strong>通知</strong>
                  <span>3 条未读</span>
                </div>
                <button className="text-button" type="button" onClick={() => setNotificationOpen(false)}>
                  全部已读
                </button>
              </div>
              <div className="notification-list">
                <button className="notification-item unread" type="button" onClick={() => navigate("runs")}>
                  <span className="notice-icon mint">
                    <Icon name="circle-check" size={18} />
                  </span>
                  <span>
                    <strong>竞品雷达周报已生成</strong>
                    <small>2 分钟前 · 可直接发送至飞书</small>
                  </span>
                </button>
                <button className="notification-item unread" type="button" onClick={() => navigate("tasks")}>
                  <span className="notice-icon amber">
                    <Icon name="triangle-alert" size={18} />
                  </span>
                  <span>
                    <strong>「客户反馈归因」工作流需确认</strong>
                    <small>18 分钟前 · 等待人工审核</small>
                  </span>
                </button>
                <button
                  className="notification-item unread"
                  type="button"
                  onClick={() => navigate("knowledge")}
                >
                  <span className="notice-icon blue">
                    <Icon name="users" size={18} />
                  </span>
                  <span>
                    <strong>知识库已就绪</strong>
                    <small>支持导入 Markdown / TXT / CSV 文档</small>
                  </span>
                </button>
              </div>
              <button className="popover-footer" type="button" onClick={() => navigate("runs")}>
                查看全部通知 <Icon name="arrow-right" size={14} />
              </button>
            </div>
          ) : null}

          <main className="main-content" id="appMain" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>

      <div
        className={"mobile-scrim" + (sidebarOpen ? " visible" : "")}
        onClick={() => setSidebarOpen(false)}
      />

      <CommandPalette
        open={commandOpen}
        onClose={() => setCommandOpen(false)}
        onNavigate={navigate}
        onPrompt={(prompt) => {
          setCommandOpen(false);
          onPrompt(prompt);
        }}
      />

      <ModelConfigModal open={modelOpen} onClose={() => setModelOpen(false)} />
    </>
  );
}
