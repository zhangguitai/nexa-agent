import { useEffect, useMemo, useRef, useState } from "react";
import { AGENTS, PROMPT_SUGGESTIONS } from "../data/seed";
import type { ViewId } from "../types";
import { Icon } from "./Icon";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: ViewId) => void;
  onPrompt: (prompt: string) => void;
}

const VIEW_COMMANDS: Array<{ view: ViewId; label: string; detail: string; icon: string; keywords: string }> =
  [
    {
      view: "dashboard",
      label: "工作台",
      detail: "总览、Agent 团队与任务输入",
      icon: "layout-dashboard",
      keywords: "首页 overview",
    },
    {
      view: "chat",
      label: "智能对话",
      detail: "流式对话、多智能体协作与来源引用",
      icon: "message-square",
      keywords: "chat 对话",
    },
    {
      view: "tasks",
      label: "任务中心",
      detail: "任务看板与人工审核",
      icon: "list-checks",
      keywords: "task 任务",
    },
    {
      view: "workflow",
      label: "工作流",
      detail: "自然语言生成工作流与真实执行",
      icon: "workflow",
      keywords: "automation 编排",
    },
    {
      view: "raglab",
      label: "RAG 实验室",
      detail: "混合检索、评测与证据追踪",
      icon: "layers",
      keywords: "rag 检索",
    },
    {
      view: "multimodal",
      label: "多模态创作",
      detail: "图像像素分析、视频抽帧与语音",
      icon: "wand-sparkles",
      keywords: "vision 多模态",
    },
    {
      view: "safety",
      label: "安全护栏",
      detail: "注入检测与 PII 脱敏",
      icon: "shield-check",
      keywords: "safety 安全",
    },
    {
      view: "mcp",
      label: "MCP 集成",
      detail: "JSON-RPC 工具与协议控制台",
      icon: "webhook",
      keywords: "mcp 协议",
    },
    {
      view: "knowledge",
      label: "知识库",
      detail: "文档管理与导入",
      icon: "book-open",
      keywords: "knowledge 知识",
    },
    { view: "tools", label: "工具连接", detail: "协作与外部工具连接", icon: "plug", keywords: "tools 工具" },
    {
      view: "runs",
      label: "运行记录",
      detail: "执行成功率、轨迹与回放",
      icon: "activity",
      keywords: "runs 记录",
    },
    {
      view: "value",
      label: "价值论证",
      detail: "ROI 测算、普惠价值与商业模型",
      icon: "heart-handshake",
      keywords: "value roi 商业",
    },
  ];

interface PaletteItem {
  type: "view" | "prompt" | "agent";
  label: string;
  detail: string;
  icon: string;
  value: string;
}

export function CommandPalette({ open, onClose, onNavigate, onPrompt }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery("");
      setIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    }
  }, [open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const views: PaletteItem[] = VIEW_COMMANDS.map((item) => ({
      type: "view" as const,
      label: item.label,
      detail: item.detail,
      icon: item.icon,
      value: item.view,
    }));
    const prompts: PaletteItem[] = PROMPT_SUGGESTIONS.map((prompt) => ({
      type: "prompt" as const,
      label: prompt.slice(0, 26) + (prompt.length > 26 ? "…" : ""),
      detail: "发送到智能对话",
      icon: "sparkles",
      value: prompt,
    }));
    const agents: PaletteItem[] = AGENTS.map((agent) => ({
      type: "agent" as const,
      label: agent.name,
      detail: agent.description,
      icon: agent.icon,
      value: agent.name,
    }));
    const all = [...views, ...prompts, ...agents];
    if (!q) return all.slice(0, 10);
    return all.filter((item) => (item.label + " " + item.detail).toLowerCase().includes(q)).slice(0, 12);
  }, [query]);

  useEffect(() => {
    if (index >= items.length) setIndex(0);
  }, [items.length, index]);

  if (!open) return null;

  const execute = (item: PaletteItem) => {
    onClose();
    if (item.type === "view") onNavigate(item.value as ViewId);
    else if (item.type === "prompt") onPrompt(item.value);
    else {
      onNavigate("chat");
      onPrompt("以「" + item.value + "」身份分析本周业务进展与下一步行动");
    }
  };

  return (
    <div
      id="commandOverlay"
      className="command-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="command-palette" role="dialog" aria-modal="true" aria-label="全局搜索">
        <div className="palette-search">
          <Icon name="search" size={18} />
          <input
            id="commandInput"
            ref={inputRef}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
              else if (event.key === "ArrowDown") {
                event.preventDefault();
                setIndex((value) => (items.length ? (value + 1) % items.length : 0));
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setIndex((value) => (items.length ? (value - 1 + items.length) % items.length : 0));
              } else if (event.key === "Enter" && items[index]) {
                event.preventDefault();
                execute(items[index]);
              }
            }}
            placeholder="搜索页面、Agent 或直接输入任务…"
            aria-label="全局搜索"
          />
          <kbd>ESC</kbd>
        </div>
        <div className="palette-results" id="commandResults">
          {items.length ? (
            items.map((item, itemIndex) => (
              <button
                key={item.type + "-" + item.value}
                className={"palette-item" + (itemIndex === index ? " active" : "")}
                type="button"
                onMouseEnter={() => setIndex(itemIndex)}
                onClick={() => execute(item)}
              >
                <span className="palette-item-icon">
                  <Icon name={item.icon} size={18} />
                </span>
                <span>
                  <strong>{item.label}</strong>
                  <small>{item.detail}</small>
                </span>
                <span className="palette-enter">↵</span>
              </button>
            ))
          ) : (
            <div className="palette-empty">
              <Icon name="search" size={22} />
              <strong>没有找到结果</strong>
              <p>试试搜索页面、Agent 或输入一个任务目标。</p>
            </div>
          )}
        </div>
        <div className="palette-footer">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> 选择
          </span>
          <span>
            <kbd>Enter</kbd> 打开
          </span>
          <span>NEXA Command</span>
        </div>
      </div>
    </div>
  );
}
