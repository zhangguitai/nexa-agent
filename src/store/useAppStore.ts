import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { DEFAULT_WORKFLOW_NODES, INITIAL_CONVERSATIONS, INITIAL_RUNS, INITIAL_TASKS } from "../data/seed";
import type {
  ChatMessage,
  Conversation,
  HealthInfo,
  RunRecord,
  TaskColumn,
  TaskItem,
  Theme,
  ValueInputs,
  WorkflowLog,
  WorkflowNode,
  WorkflowState,
} from "../types";

export function uid(prefix: string): string {
  return prefix + "-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

export function nowTime(): string {
  return new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function createInitialWorkflow(): WorkflowState {
  return {
    name: "运营周报自动化",
    goal: "生成本周产品运营周报，汇总活跃、激活、留存和渠道表现，并识别机会与风险",
    mode: "demo",
    running: false,
    selectedNodeId: "planner",
    nodes: clone(DEFAULT_WORKFLOW_NODES),
    logs: [],
  };
}

interface AppStore {
  theme: Theme;
  conversations: Conversation[];
  activeConversationId: string;
  teamMode: boolean;
  generating: boolean;
  runs: RunRecord[];
  tasks: TaskItem[];
  value: ValueInputs;
  workflow: WorkflowState;
  health: HealthInfo | null;
  setTheme: (theme: Theme) => void;
  cycleTheme: () => void;
  setHealth: (health: HealthInfo | null) => void;
  setGenerating: (value: boolean) => void;
  setTeamMode: (value: boolean) => void;
  selectConversation: (id: string) => void;
  createConversation: (title?: string) => string;
  updateConversation: (id: string, patch: Partial<Conversation>) => void;
  deleteConversation: (id: string) => void;
  addMessage: (conversationId: string, message: ChatMessage) => void;
  patchMessage: (conversationId: string, messageId: string, patch: Partial<ChatMessage>) => void;
  replaceMessage: (conversationId: string, messageId: string, replacement: ChatMessage) => void;
  addRun: (run: RunRecord) => void;
  clearRuns: () => void;
  setTaskColumn: (taskId: string, column: TaskColumn) => void;
  addTaskFromPrompt: (prompt: string) => void;
  setValue: (patch: Partial<ValueInputs>) => void;
  setWorkflowGoal: (goal: string) => void;
  setWorkflowName: (name: string) => void;
  setWorkflowNodes: (nodes: WorkflowNode[], name?: string) => void;
  setWorkflowMode: (mode: WorkflowState["mode"]) => void;
  setWorkflowRunning: (running: boolean) => void;
  setWorkflowLogs: (logs: WorkflowLog[]) => void;
  appendWorkflowLog: (log: WorkflowLog) => void;
  setSelectedWorkflowNode: (id: string) => void;
  updateWorkflowNode: (id: string, patch: Partial<WorkflowNode>) => void;
  resetWorkflow: () => void;
}

const initialTheme: Theme =
  typeof localStorage !== "undefined" && localStorage.getItem("nexa-theme") === "dark" ? "dark" : "light";

export const useAppStore = create<AppStore>()(
  persist(
    (set, get) => ({
      theme: initialTheme,
      conversations: clone(INITIAL_CONVERSATIONS),
      activeConversationId: "conv-weekly",
      teamMode: false,
      generating: false,
      runs: clone(INITIAL_RUNS),
      tasks: clone(INITIAL_TASKS),
      value: { seats: 20, hoursSaved: 4, hourlyCost: 80, plan: "standard" },
      workflow: createInitialWorkflow(),
      health: null,

      setTheme: (theme) => set({ theme }),
      cycleTheme: () => {
        const themes: Theme[] = ["light", "dark", "high-contrast"];
        const next = themes[(themes.indexOf(get().theme) + 1) % themes.length];
        set({ theme: next });
      },
      setHealth: (health) => set({ health }),
      setGenerating: (generating) => set({ generating }),
      setTeamMode: (teamMode) => set({ teamMode }),

      selectConversation: (id) => {
        if (!get().conversations.some((item) => item.id === id)) return;
        set({ activeConversationId: id });
      },
      createConversation: (title) => {
        const conversation: Conversation = {
          id: uid("conv"),
          title: title?.trim() || "新的对话",
          agent: "NEXA 通用助理",
          time: nowTime(),
          messages: [],
        };
        set((state) => ({
          conversations: [conversation, ...state.conversations],
          activeConversationId: conversation.id,
        }));
        return conversation.id;
      },
      updateConversation: (id, patch) =>
        set((state) => ({
          conversations: state.conversations.map((item) => (item.id === id ? { ...item, ...patch } : item)),
        })),
      deleteConversation: (id) =>
        set((state) => {
          const remaining = state.conversations.filter((item) => item.id !== id);
          if (!remaining.length) {
            const fresh: Conversation = {
              id: uid("conv"),
              title: "新的对话",
              agent: "NEXA 通用助理",
              time: nowTime(),
              messages: [],
            };
            return { conversations: [fresh], activeConversationId: fresh.id };
          }
          const activeConversationId =
            state.activeConversationId === id ? remaining[0].id : state.activeConversationId;
          return { conversations: remaining, activeConversationId };
        }),

      addMessage: (conversationId, message) =>
        set((state) => ({
          conversations: state.conversations.map((item) =>
            item.id === conversationId ? { ...item, messages: [...item.messages, message] } : item,
          ),
        })),
      patchMessage: (conversationId, messageId, patch) =>
        set((state) => ({
          conversations: state.conversations.map((item) =>
            item.id === conversationId
              ? {
                  ...item,
                  messages: item.messages.map((message) =>
                    message.id === messageId ? { ...message, ...patch } : message,
                  ),
                }
              : item,
          ),
        })),
      replaceMessage: (conversationId, messageId, replacement) =>
        set((state) => ({
          conversations: state.conversations.map((item) =>
            item.id === conversationId
              ? {
                  ...item,
                  messages: item.messages.map((message) =>
                    message.id === messageId ? replacement : message,
                  ),
                }
              : item,
          ),
        })),

      addRun: (run) => set((state) => ({ runs: [run, ...state.runs].slice(0, 30) })),
      clearRuns: () => set({ runs: [] }),
      setTaskColumn: (taskId, column) =>
        set((state) => ({
          tasks: state.tasks.map((task) =>
            task.id === taskId
              ? {
                  ...task,
                  column,
                  progress: column === "done" ? 100 : column === "review" ? 90 : task.progress,
                }
              : task,
          ),
        })),
      addTaskFromPrompt: (prompt) =>
        set((state) => ({
          tasks: [
            {
              id: "TASK-" + Math.floor(3000 + Math.random() * 6000),
              title: prompt.slice(0, 28),
              description: prompt,
              agent: "NEXA 通用助理",
              owner: "林默",
              due: "今天 22:00",
              column: "backlog",
              progress: 0,
              tone: "blue",
              icon: "list-checks",
            },
            ...state.tasks,
          ],
        })),
      setValue: (patch) => set((state) => ({ value: { ...state.value, ...patch } })),

      setWorkflowGoal: (goal) => set((state) => ({ workflow: { ...state.workflow, goal } })),
      setWorkflowName: (name) => set((state) => ({ workflow: { ...state.workflow, name } })),
      setWorkflowNodes: (nodes, name) =>
        set((state) => ({
          workflow: {
            ...state.workflow,
            nodes: nodes.map((node) => ({ ...node, status: "idle" })),
            selectedNodeId: nodes.find((node) => node.role === "planner")?.id ?? nodes[0]?.id ?? "",
            ...(name ? { name } : {}),
          },
        })),
      setWorkflowMode: (mode) => set((state) => ({ workflow: { ...state.workflow, mode } })),
      setWorkflowRunning: (running) => set((state) => ({ workflow: { ...state.workflow, running } })),
      setWorkflowLogs: (logs) => set((state) => ({ workflow: { ...state.workflow, logs } })),
      appendWorkflowLog: (log) =>
        set((state) => ({
          workflow: {
            ...state.workflow,
            logs: [...state.workflow.logs, log].slice(-40),
          },
        })),
      setSelectedWorkflowNode: (selectedNodeId) =>
        set((state) => ({ workflow: { ...state.workflow, selectedNodeId } })),
      updateWorkflowNode: (id, patch) =>
        set((state) => ({
          workflow: {
            ...state.workflow,
            nodes: state.workflow.nodes.map((node) => (node.id === id ? { ...node, ...patch } : node)),
          },
        })),
      resetWorkflow: () =>
        set((state) => ({
          workflow: {
            ...state.workflow,
            mode: "demo",
            running: false,
            nodes: clone(DEFAULT_WORKFLOW_NODES),
            logs: [],
            selectedNodeId: "planner",
          },
        })),
    }),
    {
      name: "nexa-react-store-v1",
      storage: createJSONStorage(() => localStorage),
      partialize: (state) =>
        ({
          theme: state.theme,
          conversations: state.conversations,
          activeConversationId: state.activeConversationId,
          teamMode: state.teamMode,
          runs: state.runs,
          tasks: state.tasks,
          value: state.value,
          workflow: {
            ...state.workflow,
            running: false,
            logs: [],
          },
        }) as Partial<AppStore>,
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<AppStore>;
        return {
          ...current,
          ...saved,
          generating: false,
          health: current.health,
          workflow: {
            ...current.workflow,
            ...(saved.workflow ?? {}),
            running: false,
          },
        };
      },
    },
  ),
);
