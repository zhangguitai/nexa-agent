import { lazy, startTransition, Suspense, useCallback, useEffect, useState } from "react";
import { AppShell } from "./components/AppShell";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Icon } from "./components/Icon";
import { ToastRegion } from "./components/ToastRegion";
import { getHealth } from "./services/api";
import { useAppStore } from "./store/useAppStore";
import type { ViewId } from "./types";

const DashboardView = lazy(() =>
  import("./views/DashboardView").then((module) => ({ default: module.DashboardView })),
);
const ChatView = lazy(() => import("./views/ChatView").then((module) => ({ default: module.ChatView })));
const TasksView = lazy(() => import("./views/TasksView").then((module) => ({ default: module.TasksView })));
const WorkflowView = lazy(() =>
  import("./views/WorkflowView").then((module) => ({ default: module.WorkflowView })),
);
const RagLabView = lazy(() =>
  import("./views/RagLabView").then((module) => ({ default: module.RagLabView })),
);
const MultimodalView = lazy(() =>
  import("./views/MultimodalView").then((module) => ({ default: module.MultimodalView })),
);
const SafetyView = lazy(() =>
  import("./views/SafetyView").then((module) => ({ default: module.SafetyView })),
);
const McpView = lazy(() => import("./views/McpView").then((module) => ({ default: module.McpView })));
const KnowledgeView = lazy(() =>
  import("./views/KnowledgeView").then((module) => ({ default: module.KnowledgeView })),
);
const ToolsView = lazy(() => import("./views/ToolsView").then((module) => ({ default: module.ToolsView })));
const RunsView = lazy(() => import("./views/RunsView").then((module) => ({ default: module.RunsView })));
const ValueView = lazy(() => import("./views/ValueView").then((module) => ({ default: module.ValueView })));

const VIEW_PREFETCHERS: Record<ViewId, () => Promise<unknown>> = {
  dashboard: () => import("./views/DashboardView"),
  chat: () => import("./views/ChatView"),
  tasks: () => import("./views/TasksView"),
  workflow: () => import("./views/WorkflowView"),
  raglab: () => import("./views/RagLabView"),
  multimodal: () => import("./views/MultimodalView"),
  safety: () => import("./views/SafetyView"),
  mcp: () => import("./views/McpView"),
  knowledge: () => import("./views/KnowledgeView"),
  tools: () => import("./views/ToolsView"),
  runs: () => import("./views/RunsView"),
  value: () => import("./views/ValueView"),
};

const VALID_VIEWS: ViewId[] = [
  "dashboard",
  "chat",
  "tasks",
  "workflow",
  "raglab",
  "multimodal",
  "safety",
  "mcp",
  "knowledge",
  "tools",
  "runs",
  "value",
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

function viewFromHash(): ViewId {
  const raw = window.location.hash.replace(/^#\/?/, "");
  return (VALID_VIEWS as string[]).includes(raw) ? (raw as ViewId) : "dashboard";
}

function ViewFallback() {
  return (
    <div className="view cap-view">
      <div className="cap-empty">
        <span className="pending-loader" />
        <p>正在加载视图模块…</p>
      </div>
    </div>
  );
}

export default function App() {
  const [view, setView] = useState<ViewId>(viewFromHash);
  const [queuedPrompt, setQueuedPrompt] = useState("");
  const theme = useAppStore((state) => state.theme);
  const setHealth = useAppStore((state) => state.setHealth);
  const createConversation = useAppStore((state) => state.createConversation);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useEffect(() => {
    let alive = true;
    getHealth()
      .then((health) => {
        if (alive) setHealth(health);
      })
      .catch(() => {
        if (alive) setHealth(null);
      });
    return () => {
      alive = false;
    };
  }, [setHealth]);

  useEffect(() => {
    const onHashChange = () => setView(viewFromHash());
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  useEffect(() => {
    document.title = VIEW_TITLES[view] + " · NEXA Agent Workspace";
  }, [view]);

  const navigate = useCallback((next: ViewId) => {
    startTransition(() => setView(next));
    if (window.location.hash !== "#" + next) {
      window.history.replaceState(null, "", "#" + next);
    }
  }, []);

  const prefetchView = useCallback((next: ViewId) => {
    void VIEW_PREFETCHERS[next]?.();
  }, []);

  const handlePrompt = useCallback(
    (prompt: string) => {
      navigate("chat");
      if (!prompt.trim()) {
        createConversation();
        setQueuedPrompt("");
        return;
      }
      setQueuedPrompt(prompt);
    },
    [createConversation, navigate],
  );

  const renderView = () => {
    switch (view) {
      case "dashboard":
        return <DashboardView onNavigate={navigate} onPrompt={handlePrompt} />;
      case "chat":
        return <ChatView queuedPrompt={queuedPrompt} onPromptConsumed={() => setQueuedPrompt("")} />;
      case "tasks":
        return <TasksView />;
      case "workflow":
        return <WorkflowView />;
      case "raglab":
        return <RagLabView />;
      case "multimodal":
        return <MultimodalView />;
      case "safety":
        return <SafetyView />;
      case "mcp":
        return <McpView />;
      case "knowledge":
        return <KnowledgeView />;
      case "tools":
        return <ToolsView />;
      case "runs":
        return <RunsView />;
      case "value":
        return <ValueView onNavigate={navigate} />;
      default:
        return (
          <div className="view cap-view">
            <div className="cap-empty">
              <Icon name="circle-alert" size={24} />
              <p>未知页面。</p>
            </div>
          </div>
        );
    }
  };

  return (
    <ErrorBoundary>
      <AppShell activeView={view} onNavigate={navigate} onPrompt={handlePrompt} onPrefetch={prefetchView}>
        <ErrorBoundary resetKey={view}>
          <Suspense fallback={<ViewFallback />}>{renderView()}</Suspense>
        </ErrorBoundary>
      </AppShell>
      <ToastRegion />
    </ErrorBoundary>
  );
}
