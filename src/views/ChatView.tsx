import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { PROMPT_SUGGESTIONS } from "../data/seed";
import { computeGrounding } from "../lib/grounding";
import { streamSSE } from "../lib/sse";
import { createRuntimeTask as persistRuntimeTask, queryRag } from "../services/api";
import { useAppStore, nowTime, uid } from "../store/useAppStore";
import { useToastStore } from "../store/useToastStore";
import type {
  AgentReview,
  ChatMessage,
  Conversation,
  EvidenceBundle,
  GroundingReport,
  HandoffTrace,
  RunRecord,
  RuntimeMode,
  SafetyRisk,
  SourceRef,
  ToolTrace,
} from "../types";
import { EvidencePack } from "../components/EvidencePack";
import { Icon } from "../components/Icon";
import { Markdown } from "../components/Markdown";
import { StatusBadge } from "../components/StatusBadge";

interface ChatViewProps {
  queuedPrompt?: string;
  onPromptConsumed?: () => void;
}

interface ActiveRun {
  conversationId: string;
  messageId: string;
  active: boolean;
  content: string;
  plan: string[];
  toolTrace: ToolTrace[];
  sources: SourceRef[];
  handoffs: HandoffTrace[];
  review?: AgentReview;
  researchNote?: string;
  safety?: { blocked: boolean; risks: SafetyRisk[] };
  grounding?: GroundingReport | null;
  evidence?: EvidenceBundle | null;
  mode: RuntimeMode;
  error: string;
  startedAt: number;
  raf: number | null;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: any) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: any) => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

const STAGE_TITLES = ["正在规划执行步骤", "正在调用企业工具", "正在校验证据与风险", "正在生成最终结果"];

function PendingCard({ stage }: { stage?: string }) {
  const [stageIndex, setStageIndex] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setStageIndex((index) => (index + 1) % STAGE_TITLES.length), 950);
    return () => window.clearInterval(timer);
  }, []);
  const title = stage || STAGE_TITLES[stageIndex];
  return (
    <div className="pending-card">
      <div className="pending-head">
        <span className="pending-loader" />
        <div>
          <strong>{title}</strong>
          <small>Agent 正在自主规划执行路径并记录可审计轨迹</small>
        </div>
      </div>
      <div className="pending-steps">
        {["理解目标", "规划步骤", "检索证据", "生成结果"].map((label, index) => (
          <span key={label} className={index <= stageIndex ? "active" : ""}>
            <i>{index + 1}</i> {label}
            <b />
          </span>
        ))}
      </div>
    </div>
  );
}

function MessageCard({
  message,
  onCopy,
  onRegenerate,
  onSpeak,
  onCreateTask,
}: {
  message: ChatMessage;
  onCopy: (message: ChatMessage) => void;
  onRegenerate: (message: ChatMessage) => void;
  onSpeak: (message: ChatMessage) => void;
  onCreateTask: (message: ChatMessage) => void;
}) {
  if (message.role === "user") {
    return (
      <div className="message-row user-message">
        <div className="message-body">
          <div className="message-meta">
            <span>你</span>
            <span>{message.time || "刚刚"}</span>
          </div>
          <div className="user-bubble">
            <Markdown content={message.content} />
          </div>
        </div>
        <span className="avatar avatar-lin">林</span>
      </div>
    );
  }

  if (message.pending) {
    return (
      <div className="message-row assistant-message pending-message">
        <span className="agent-avatar">
          <Icon name="sparkles" size={19} />
        </span>
        <div className="message-body wide">
          <div className="message-meta">
            <span>
              <strong>NEXA Agent</strong> <i className="live-dot" /> 正在执行
            </span>
            <span>{message.time || "刚刚"}</span>
          </div>
          <PendingCard stage={message.stage} />
        </div>
      </div>
    );
  }

  const sourceCount = message.sources?.length ?? 0;
  const grounding = message.grounding;
  return (
    <div className="message-row assistant-message">
      <span className="agent-avatar">
        <Icon name="sparkles" size={19} />
      </span>
      <div className="message-body wide">
        <div className="message-meta">
          <span>
            <strong>NEXA Agent</strong>
            <span className="agent-mode">{message.mode === "llm" ? "LLM" : "DEMO"}</span>
          </span>
          <span>{message.time || "刚刚"}</span>
        </div>

        {message.safety?.blocked ? (
          <div className="safety-alert">
            <Icon name="triangle-alert" size={18} />
            <strong>安全护栏已拦截</strong>
            <small>该请求包含可疑的提示词注入内容，未执行任何工具调用。</small>
          </div>
        ) : null}

        {message.plan?.length ? (
          <div className="plan-strip">
            <span className="plan-title">
              <Icon name="brain" size={15} /> 执行计划
            </span>
            {message.plan.map((step, index) => (
              <span className="plan-step" key={step + index}>
                <i>{String(index + 1).padStart(2, "0")}</i>
                {step}
              </span>
            ))}
          </div>
        ) : null}

        <div className={"agent-message-content" + (message.streaming ? " is-streaming" : "")}>
          <Markdown content={message.content} />
          {message.streaming ? <span className="stream-cursor" /> : null}
        </div>

        {message.researchNote ? (
          <div className="handoff-trace">
            <div className="handoff-role">Researcher 研究摘要</div>
            <p>{message.researchNote}</p>
          </div>
        ) : null}

        {message.handoffs?.length ? (
          <div className="handoff-list">
            {message.handoffs.map((handoff, index) => (
              <div className="handoff-row" key={handoff.from + handoff.to + index}>
                <span className="handoff-role">{handoff.from}</span>
                <span className="handoff-arrow">→</span>
                <span className="handoff-role">{handoff.to}</span>
                <span className="handoff-task">{handoff.task}</span>
                <StatusBadge
                  label={handoff.status === "done" ? "完成" : "进行中"}
                  tone={handoff.status === "done" ? "ready" : "running"}
                />
              </div>
            ))}
          </div>
        ) : null}

        {message.review ? (
          <div className={"handoff-review" + (message.review.passed ? "" : " warning")}>
            <strong>Reviewer 审查：{message.review.score.toFixed(2)}</strong>
            <span>
              {message.review.gaps.length
                ? "待补充：" + message.review.gaps.join("；")
                : "覆盖目标、证据与风险提示，未发现明显缺口。"}
            </span>
          </div>
        ) : null}

        {message.toolTrace?.length ? (
          <details className="tool-trace">
            <summary>
              <Icon name="terminal" size={15} />
              工具调用轨迹（{message.toolTrace.length}）
              <Icon name="chevron-down" size={14} />
            </summary>
            <div className="trace-list">
              {message.toolTrace.map((trace, index) => (
                <div className="trace-row" key={trace.label + index}>
                  <span className="trace-number">{String(index + 1).padStart(2, "0")}</span>
                  <span className="trace-icon">
                    <Icon name={trace.status === "error" ? "triangle-alert" : "check"} size={14} />
                  </span>
                  <div>
                    <strong>{trace.label}</strong>
                    <small>{trace.detail}</small>
                  </div>
                  <span className={"trace-status " + trace.status}>
                    {trace.status === "error" ? "失败" : "完成"}
                  </span>
                </div>
              ))}
            </div>
          </details>
        ) : null}

        {sourceCount ? (
          <div className="message-sources">
            <span>
              <Icon name="book-open" size={15} /> 参考来源（{sourceCount}）
            </span>
            {message.sources?.map((source) => (
              <button type="button" key={source.id} title={source.snippet || source.title}>
                {source.title}
              </button>
            ))}
          </div>
        ) : null}

        {grounding ? (
          <div className={"grounding-box " + grounding.verdict}>
            <div className={"grounding-badge " + grounding.verdict}>
              <Icon name={grounding.verdict === "strong" ? "shield-check" : "circle-alert"} size={15} />
              <span>
                {typeof grounding.supportedClaims === "number" && typeof grounding.totalClaims === "number"
                  ? `证据核验：${grounding.supportedClaims}/${grounding.totalClaims} 条论断有来源支撑`
                  : "证据支撑度：" +
                    (grounding.verdict === "strong"
                      ? "较强"
                      : grounding.verdict === "partial"
                        ? "中等"
                        : "偏弱")}
                {" · 论断覆盖 "}
                {Math.round((grounding.claimCoverage ?? grounding.citationCoverage) * 100)}%{" · 词面支撑 "}
                {Math.round(grounding.lexicalSupport * 100)}%
              </span>
            </div>
            {grounding.claims?.length ? (
              <details className="grounding-details">
                <summary>
                  查看逐句核验（{grounding.supportedClaims ?? 0} 条有据 /{" "}
                  {grounding.unsupportedClaims?.length ?? 0} 条待核实）
                </summary>
                <div className="grounding-claims">
                  {grounding.claims.map((claim, index) => (
                    <div
                      className={"grounding-claim " + (claim.supported ? "ok" : "unverified")}
                      key={claim.text.slice(0, 24) + index}
                    >
                      <span className="claim-mark">
                        <Icon name={claim.supported ? "check" : "triangle-alert"} size={13} />
                      </span>
                      <div>
                        <p>{claim.text}</p>
                        <small>
                          {claim.supported
                            ? `来源：${claim.sourceTitle || "检索证据"} · 支撑度 ${Math.round(
                                claim.support * 100,
                              )}%`
                            : `未找到直接来源 · 最高支撑度 ${Math.round(claim.support * 100)}%`}
                        </small>
                      </div>
                    </div>
                  ))}
                </div>
                {grounding.note ? <p className="grounding-note">{grounding.note}</p> : null}
              </details>
            ) : null}
            {grounding.evidenceContribution?.length && grounding.evidenceContribution[0].marginal > 0 ? (
              <p className="grounding-marginal">
                <Icon name="fingerprint" size={13} /> 关键证据：来源 [
                {grounding.evidenceContribution[0].sourceIndex}]{" "}
                {grounding.evidenceContribution[0].title || "检索证据"} · 边际贡献 +
                {Math.round(grounding.evidenceContribution[0].marginal * 100)}%（留一法）
              </p>
            ) : null}
            {grounding.numericMismatches?.length ? (
              <p className="grounding-marginal warn">
                <Icon name="triangle-alert" size={13} /> 数字未在来源中核实：
                {grounding.numericMismatches[0].slice(0, 42)}
              </p>
            ) : null}
          </div>
        ) : null}

        {message.evidence ? <EvidencePack bundle={message.evidence} compact /> : null}

        <div className="message-actions">
          <button className="icon-button tiny" type="button" title="复制回答" onClick={() => onCopy(message)}>
            <Icon name="copy" size={15} />
          </button>
          <button
            className="icon-button tiny"
            type="button"
            title="重新生成"
            onClick={() => onRegenerate(message)}
          >
            <Icon name="refresh" size={15} />
          </button>
          <button
            className="icon-button tiny"
            type="button"
            title="朗读回答"
            onClick={() => onSpeak(message)}
          >
            <Icon name="volume-2" size={15} />
          </button>
          <span className="message-action-divider" />
          <button className="text-button small" type="button" onClick={() => onCreateTask(message)}>
            <Icon name="plus" size={14} /> 转为任务
          </button>
        </div>
      </div>
    </div>
  );
}

function buildConversationMarkdown(conversation: Conversation): string {
  const lines = [
    "# " + conversation.title,
    "",
    "> Agent：" + conversation.agent + " · 导出时间：" + new Date().toLocaleString("zh-CN"),
    "",
  ];
  for (const message of conversation.messages) {
    if (message.pending) continue;
    const role = message.role === "user" ? "用户" : "NEXA";
    lines.push("## " + role + (message.time ? " · " + message.time : ""), "", message.content || "", "");
    if (message.plan?.length)
      lines.push("**执行计划**：", ...message.plan.map((step, index) => index + 1 + ". " + step), "");
    if (message.toolTrace?.length) {
      lines.push(
        "**工具轨迹**：",
        ...message.toolTrace.map((trace) => "- " + trace.label + "：" + trace.detail),
        "",
      );
    }
    if (message.sources?.length) {
      lines.push(
        "**参考来源**：",
        ...message.sources.map((source) => "- " + source.title + "（" + source.type + "）"),
        "",
      );
    }
    if (message.grounding) {
      lines.push(
        "**证据核验**：" +
          (typeof message.grounding.supportedClaims === "number" &&
          typeof message.grounding.totalClaims === "number"
            ? `${message.grounding.supportedClaims}/${message.grounding.totalClaims} 条论断有来源支撑`
            : "词面支撑 " + Math.round(message.grounding.lexicalSupport * 100) + "%") +
          "（论断覆盖 " +
          Math.round((message.grounding.claimCoverage ?? message.grounding.citationCoverage) * 100) +
          "%）",
        "",
      );
      if (message.grounding.unsupportedClaims?.length) {
        lines.push(
          "**待核实论断**：",
          ...message.grounding.unsupportedClaims.map((claim) => "- " + claim),
          "",
        );
      }
    }
  }
  return lines.join("\n");
}

export function ChatView({ queuedPrompt, onPromptConsumed }: ChatViewProps) {
  const conversations = useAppStore((state) => state.conversations);
  const activeConversationId = useAppStore((state) => state.activeConversationId);
  const teamMode = useAppStore((state) => state.teamMode);
  const generating = useAppStore((state) => state.generating);
  const health = useAppStore((state) => state.health);
  const createConversation = useAppStore((state) => state.createConversation);
  const selectConversation = useAppStore((state) => state.selectConversation);
  const deleteConversation = useAppStore((state) => state.deleteConversation);
  const addMessage = useAppStore((state) => state.addMessage);
  const patchMessage = useAppStore((state) => state.patchMessage);
  const replaceMessage = useAppStore((state) => state.replaceMessage);
  const updateConversation = useAppStore((state) => state.updateConversation);
  const setGenerating = useAppStore((state) => state.setGenerating);
  const setTeamMode = useAppStore((state) => state.setTeamMode);
  const addRun = useAppStore((state) => state.addRun);
  const addTaskFromPrompt = useAppStore((state) => state.addTaskFromPrompt);
  const pushToast = useToastStore((state) => state.push);

  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  const [listening, setListening] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const runRef = useRef<ActiveRun | null>(null);

  const activeConversation = useMemo(
    () => conversations.find((conversation) => conversation.id === activeConversationId) ?? conversations[0],
    [conversations, activeConversationId],
  );

  const scrollToBottom = useCallback((smooth = false) => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior: smooth ? "smooth" : "auto" });
  }, []);

  useEffect(() => {
    scrollToBottom(false);
  }, [activeConversationId, scrollToBottom]);

  useEffect(() => {
    if (!activeConversation) return;
    const timer = window.requestAnimationFrame(() => scrollToBottom(false));
    return () => window.cancelAnimationFrame(timer);
  }, [activeConversation, scrollToBottom]);

  const ensureActive = useCallback(
    (mode: RuntimeMode) => {
      const run = runRef.current;
      if (!run || run.active) return;
      run.active = true;
      const message: ChatMessage = {
        id: run.messageId,
        role: "assistant",
        content: "",
        time: nowTime(),
        streaming: true,
        mode,
        plan: [],
        toolTrace: [],
        handoffs: [],
        sources: [],
      };
      replaceMessage(run.conversationId, run.messageId, message);
    },
    [replaceMessage],
  );

  const sendMessage = useCallback(
    async (rawPrompt: string) => {
      const prompt = rawPrompt.trim();
      if (!prompt || useAppStore.getState().generating) return;
      let conversationId = useAppStore.getState().activeConversationId;
      let conversation = useAppStore.getState().conversations.find((item) => item.id === conversationId);
      if (!conversation) {
        conversationId = createConversation(prompt.slice(0, 24));
        conversation = useAppStore.getState().conversations.find((item) => item.id === conversationId);
      }
      if (!conversation) return;

      const historyMessages = conversation.messages
        .filter((message) => !message.pending)
        .slice(-10)
        .map((message) => ({ role: message.role, content: message.content }));
      if (!conversation.messages.length) {
        updateConversation(conversationId, {
          title: prompt.slice(0, 24) + (prompt.length > 24 ? "…" : ""),
          time: nowTime(),
        });
      }

      const userMessage: ChatMessage = { id: uid("user"), role: "user", content: prompt, time: nowTime() };
      const assistantId = uid("assistant");
      const pendingMessage: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        time: nowTime(),
        pending: true,
        stage: "正在理解任务目标",
      };
      addMessage(conversationId, userMessage);
      addMessage(conversationId, pendingMessage);
      updateConversation(conversationId, { time: nowTime() });
      setInput("");
      setGenerating(true);

      const history = [...historyMessages, { role: "user" as const, content: prompt }].slice(-10);
      const controller = new AbortController();
      abortRef.current = controller;
      const run: ActiveRun = {
        conversationId,
        messageId: assistantId,
        active: false,
        content: "",
        plan: [],
        toolTrace: [],
        sources: [],
        handoffs: [],
        grounding: null,
        evidence: null,
        mode: "demo",
        error: "",
        startedAt: performance.now(),
        raf: null,
      };
      runRef.current = run;

      const handleEvent = (event: string, data: any) => {
        if (run.error) return;
        if (event === "meta" && (data?.mode === "llm" || data?.mode === "demo")) {
          run.mode = data.mode;
        }
        ensureActive(run.mode);

        if (event === "meta") {
          patchMessage(run.conversationId, run.messageId, { mode: run.mode });
        } else if (event === "plan") {
          run.plan = Array.isArray(data) ? data.map(String) : [];
          patchMessage(run.conversationId, run.messageId, { plan: run.plan });
        } else if (event === "trace") {
          run.toolTrace = [...run.toolTrace, data as ToolTrace];
          patchMessage(run.conversationId, run.messageId, { toolTrace: run.toolTrace });
        } else if (event === "handoff") {
          run.handoffs = [...run.handoffs, data as HandoffTrace];
          patchMessage(run.conversationId, run.messageId, { handoffs: run.handoffs });
        } else if (event === "review") {
          run.review = data as AgentReview;
          patchMessage(run.conversationId, run.messageId, { review: run.review });
        } else if (event === "note") {
          run.researchNote = String(data?.text || "");
          patchMessage(run.conversationId, run.messageId, { researchNote: run.researchNote });
        } else if (event === "sources") {
          run.sources = Array.isArray(data) ? (data as SourceRef[]) : [];
          patchMessage(run.conversationId, run.messageId, { sources: run.sources });
        } else if (event === "revision") {
          run.content = String(data?.text || "");
          patchMessage(run.conversationId, run.messageId, { content: run.content, streaming: false });
        } else if (event === "delta") {
          run.content += String(data?.text || "");
          if (run.raf === null) {
            run.raf = window.requestAnimationFrame(() => {
              run.raf = null;
              if (!runRef.current || runRef.current.messageId !== run.messageId) return;
              patchMessage(run.conversationId, run.messageId, { content: run.content, streaming: true });
              scrollToBottom(false);
            });
          }
        } else if (event === "grounding") {
          run.grounding = data as GroundingReport;
          patchMessage(run.conversationId, run.messageId, { grounding: run.grounding });
        } else if (event === "evidence") {
          run.evidence = data as EvidenceBundle;
          patchMessage(run.conversationId, run.messageId, { evidence: run.evidence });
        } else if (event === "error") {
          run.error = String(data?.message || "流式输出出错");
        } else if (event === "done") {
          if (run.raf !== null) {
            window.cancelAnimationFrame(run.raf);
            run.raf = null;
          }
          if (data?.mode === "llm" || data?.mode === "demo") run.mode = data.mode;
          run.safety = data?.safety;
          if (data?.grounding) run.grounding = data.grounding as GroundingReport;
          patchMessage(run.conversationId, run.messageId, {
            content: run.content,
            streaming: false,
            pending: false,
            mode: run.mode,
            safety: run.safety,
            sources: run.sources,
            plan: run.plan,
            toolTrace: run.toolTrace,
            handoffs: run.handoffs,
            review: run.review,
            researchNote: run.researchNote,
            evidence: run.evidence ?? undefined,
            ...(run.grounding ? { grounding: run.grounding } : {}),
          });
        }
      };

      try {
        await streamSSE<any>(teamMode ? "/api/agent/team/stream" : "/api/agent/stream", {
          body: teamMode ? { goal: prompt, messages: history } : { messages: history },
          signal: controller.signal,
          onEvent: handleEvent,
        });
        if (controller.signal.aborted) return;

        if (run.error) {
          const errorText = (run.content ? run.content + "\n\n" : "") + "> 本轮执行遇到问题：" + run.error;
          if (!run.active) {
            replaceMessage(conversationId, assistantId, {
              id: assistantId,
              role: "assistant",
              content: errorText,
              time: nowTime(),
              mode: "demo",
              streaming: false,
            });
          } else {
            patchMessage(conversationId, assistantId, { content: errorText, streaming: false });
          }
          pushToast("执行遇到问题", run.error, "warning");
        } else {
          if (!run.active) ensureActive(run.mode);
          patchMessage(conversationId, assistantId, { streaming: false, pending: false });
          const duration = ((performance.now() - run.startedAt) / 1000).toFixed(1) + "s";
          const steps = (run.plan.length ? run.plan : ["理解目标", "检索证据", "生成交付物"]).map(
            (step) => [step, "已完成"] as [string, string],
          );
          const runRecord: RunRecord = {
            id: "RUN-" + Math.random().toString(16).slice(2, 7).toUpperCase(),
            name: conversation.title || prompt.slice(0, 20),
            agent: teamMode ? "多智能体协作" : "NEXA Agent",
            trigger: "智能对话",
            status: "success",
            duration,
            tokens: run.content.length + " 字",
            time: "刚刚",
            mode: run.mode,
            sources: run.sources.length,
            steps,
          };
          addRun(runRecord);
        }

        if (!run.grounding && !run.error && run.sources.length && run.content) {
          try {
            const retrieved = await queryRag(prompt, 4);
            const grounding: GroundingReport = computeGrounding(
              run.content,
              run.sources,
              retrieved.retrieved.map((item) => item.content),
            );
            patchMessage(conversationId, assistantId, { grounding });
          } catch {
            // Grounding is an auxiliary explainability check; keep the main answer on failure.
          }
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          const message = error instanceof Error ? error.message : "网络异常";
          const errorText =
            (run.content ? run.content + "\n\n" : "") +
            "> 本轮执行遇到问题：" +
            message +
            "。请检查服务或模型配置后重试。";
          if (!run.active) {
            replaceMessage(conversationId, assistantId, {
              id: assistantId,
              role: "assistant",
              content: errorText,
              time: nowTime(),
              mode: "demo",
              streaming: false,
            });
          } else {
            patchMessage(conversationId, assistantId, { content: errorText, streaming: false });
          }
          pushToast("对话执行失败", message, "warning");
        }
      } finally {
        if (run.raf !== null) window.cancelAnimationFrame(run.raf);
        if (runRef.current?.messageId === assistantId) {
          runRef.current = null;
          setGenerating(false);
        }
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [
      addMessage,
      addRun,
      createConversation,
      ensureActive,
      patchMessage,
      pushToast,
      replaceMessage,
      scrollToBottom,
      setGenerating,
      teamMode,
      updateConversation,
    ],
  );

  useEffect(() => {
    if (!queuedPrompt) return;
    onPromptConsumed?.();
    void sendMessage(queuedPrompt);
  }, [onPromptConsumed, queuedPrompt, sendMessage]);

  const stopGeneration = () => {
    const run = runRef.current;
    abortRef.current?.abort();
    if (run) {
      if (run.raf !== null) window.cancelAnimationFrame(run.raf);
      const stopText = run.content
        ? run.content + "\n\n> 已停止本次执行，保留已生成内容。"
        : "已停止本次执行。你可以调整目标或补充信息后重新发起。";
      if (run.active) {
        patchMessage(run.conversationId, run.messageId, {
          content: stopText,
          streaming: false,
          pending: false,
        });
      } else {
        replaceMessage(run.conversationId, run.messageId, {
          id: run.messageId,
          role: "assistant",
          content: stopText,
          time: nowTime(),
          streaming: false,
        });
      }
      runRef.current = null;
    }
    setGenerating(false);
    pushToast("已停止执行", "已取消上游模型请求", "neutral");
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void sendMessage(input);
  };

  const regenerate = (message: ChatMessage) => {
    if (generating || !activeConversation) return;
    const index = activeConversation.messages.findIndex((item) => item.id === message.id);
    const previousUser = [...activeConversation.messages.slice(0, index)]
      .reverse()
      .find((item) => item.role === "user");
    if (previousUser) void sendMessage(previousUser.content);
  };

  const copyMessage = async (message: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(message.content);
      pushToast("已复制回答", "内容已写入剪贴板", "success");
    } catch {
      pushToast("复制失败", "当前浏览器不允许访问剪贴板", "warning");
    }
  };

  const speakMessage = (message: ChatMessage) => {
    if (!("speechSynthesis" in window)) {
      pushToast("朗读不可用", "当前浏览器不支持 SpeechSynthesis", "warning");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(message.content.replace(/[#>*]/g, ""));
    utterance.lang = "zh-CN";
    window.speechSynthesis.speak(utterance);
    pushToast("开始朗读", "可通过浏览器或系统音量调整", "neutral");
  };

  const createTask = async (message: ChatMessage) => {
    const summary = message.content.replace(/\s+/g, " ").trim();
    const title = (summary.slice(0, 32) || "来自对话的行动项").replace(/[#>*`]/g, "");
    try {
      const result = await persistRuntimeTask({
        title,
        description: summary.slice(0, 500) || "来自智能对话的行动项",
        owner: "林默",
        due: "待确认",
        column: "review",
        progress: 90,
      });
      pushToast("已写入任务中心", `任务 ${result.task.id} 等待人工审核`, "success");
    } catch {
      addTaskFromPrompt(summary.slice(0, 180) || "来自对话的行动项");
      pushToast("已转为本地任务", "服务端不可用，已暂存在本机任务中心", "neutral");
    }
  };

  const exportConversation = () => {
    if (!activeConversation) return;
    const blob = new Blob([buildConversationMarkdown(activeConversation)], {
      type: "text/markdown;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = (activeConversation.title.replace(/[\\/:*?"<>|]/g, "_") || "NEXA对话") + ".md";
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    pushToast("对话已导出", "Markdown 文件已保存到下载目录", "success");
  };

  const toggleVoice = () => {
    const speechWindow = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const SpeechRecognitionCtor = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
    if (!SpeechRecognitionCtor) {
      pushToast("语音输入不可用", "当前浏览器不支持 Web Speech API，请使用 Chrome 或 Edge", "warning");
      return;
    }
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      recognitionRef.current = null;
      setListening(false);
      return;
    }
    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.lang = "zh-CN";
      recognition.interimResults = true;
      recognition.maxAlternatives = 1;
      let finalText = "";
      recognition.onresult = (event: any) => {
        let interim = "";
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const transcript = event.results[i][0].transcript;
          if (event.results[i].isFinal) finalText += transcript;
          else interim += transcript;
        }
        setInput((finalText + interim).trim());
      };
      recognition.onend = () => {
        recognitionRef.current = null;
        setListening(false);
        if (finalText.trim()) pushToast("语音已转写", "内容已填入输入框，确认后发送", "success");
      };
      recognition.onerror = (event: any) => {
        recognitionRef.current = null;
        setListening(false);
        pushToast(
          "语音输入",
          event?.error === "not-allowed" ? "麦克风权限被拒绝" : "语音识别失败",
          "warning",
        );
      };
      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
      pushToast("正在聆听…", "说出任务，再次点击麦克风可停止", "neutral");
    } catch {
      recognitionRef.current = null;
      setListening(false);
      pushToast("语音输入不可用", "无法启动麦克风，请检查浏览器权限", "warning");
    }
  };

  const visibleConversations = conversations.filter((conversation) =>
    (conversation.title + " " + conversation.agent).toLowerCase().includes(search.trim().toLowerCase()),
  );
  const lastAssistant = [...(activeConversation?.messages ?? [])]
    .reverse()
    .find((message) => message.role === "assistant" && !message.pending);

  return (
    <div className="view chat-view">
      <div className="chat-layout">
        <aside className="chat-list-panel">
          <div className="chat-list-head">
            <div>
              <span className="section-kicker">CONVERSATIONS</span>
              <h2>对话</h2>
            </div>
            <button
              className="icon-button soft"
              type="button"
              aria-label="新建对话"
              onClick={() => {
                createConversation();
                setInput("");
              }}
            >
              <Icon name="plus" size={18} />
            </button>
          </div>
          <div className="conversation-search">
            <Icon name="search" size={16} />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="搜索对话"
              aria-label="搜索对话"
            />
          </div>
          <div className="conversation-group-label">最近对话</div>
          <div className="conversation-list">
            {visibleConversations.map((conversation) => (
              <div
                className={"conversation-item" + (conversation.id === activeConversationId ? " active" : "")}
                key={conversation.id}
              >
                <button
                  className="conversation-icon"
                  type="button"
                  aria-label="选择对话"
                  onClick={() => selectConversation(conversation.id)}
                >
                  <Icon name="message-square" size={15} />
                </button>
                <button
                  className="conversation-copy"
                  type="button"
                  onClick={() => selectConversation(conversation.id)}
                >
                  <strong>{conversation.title}</strong>
                  <small>
                    {conversation.agent} · {conversation.time}
                  </small>
                </button>
                <button
                  className="conversation-more"
                  type="button"
                  aria-label="删除对话"
                  onClick={() => deleteConversation(conversation.id)}
                >
                  <Icon name="trash" size={14} />
                </button>
              </div>
            ))}
            {!visibleConversations.length ? (
              <div className="cap-empty compact">
                <p>没有匹配的对话。</p>
              </div>
            ) : null}
          </div>
          <div className="chat-list-footer">
            <span className="agent-avatar tiny">
              <Icon name="sparkles" size={15} />
            </span>
            <span>
              <strong>{health?.mode === "llm" ? "真实模型在线" : "演示环境在线"}</strong>
              <small>{health?.ragDocuments ?? 20} 篇知识 · 多智能体会话已就绪</small>
            </span>
            <i className="online-dot" />
          </div>
        </aside>

        <section className="conversation-panel">
          <div className="conversation-topbar">
            <div className="agent-selector">
              <span className="agent-avatar small">
                <Icon name="sparkles" size={16} />
              </span>
              <span>
                <strong>{teamMode ? "NEXA Multi-Agent Team" : "NEXA 通用助理"}</strong>
                <small>
                  {teamMode ? "Planner · Researcher · Reviewer · Writer" : "自主规划 · 混合 RAG · 工具调用"}
                </small>
              </span>
            </div>
            <div className="conversation-tools">
              <button
                className="icon-button"
                type="button"
                title="导出对话为 Markdown"
                onClick={exportConversation}
              >
                <Icon name="download" size={17} />
              </button>
            </div>
          </div>

          <div className="chat-scroll" ref={scrollRef}>
            <div className="chat-thread">
              {activeConversation?.messages.length ? (
                activeConversation.messages.map((message) => (
                  <MessageCard
                    key={message.id}
                    message={message}
                    onCopy={copyMessage}
                    onRegenerate={regenerate}
                    onSpeak={speakMessage}
                    onCreateTask={createTask}
                  />
                ))
              ) : (
                <div className="chat-welcome">
                  <div className="welcome-agent-mark">
                    <Icon name="sparkles" size={28} />
                  </div>
                  <h2>有什么任务交给 NEXA？</h2>
                  <p>描述目标，Agent 会自动规划、检索证据、调用工具并交付可追溯结果。</p>
                  <div className="welcome-capabilities">
                    <span>
                      <Icon name="brain" size={16} /> 自主规划
                    </span>
                    <span>
                      <Icon name="layers" size={16} /> 混合 RAG
                    </span>
                    <span>
                      <Icon name="users" size={16} /> 多智能体协作
                    </span>
                    <span>
                      <Icon name="shield-check" size={16} /> 安全护栏
                    </span>
                  </div>
                  <div className="welcome-suggestions">
                    {PROMPT_SUGGESTIONS.slice(0, 3).map((suggestion) => (
                      <button key={suggestion} type="button" onClick={() => setInput(suggestion)}>
                        {suggestion}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="chat-composer-wrap">
            <form className="chat-composer" onSubmit={submit}>
              <div className="composer-context">
                <span className="context-chip">
                  <Icon name="book-open" size={14} /> 企业知识库
                </span>
                <span className="context-chip">
                  <Icon name="plug" size={14} /> {health?.mcpTools ?? 7} 个工具可用
                </span>
                <button
                  type="button"
                  className={"context-chip team-toggle" + (teamMode ? " active" : "")}
                  aria-pressed={teamMode}
                  onClick={() => setTeamMode(!teamMode)}
                >
                  <Icon name="users" size={14} />
                  {teamMode ? "协作编排已开启" : "开启协作编排"}
                </button>
                <span className="composer-mode">
                  {health?.mode === "llm" ? "LLM 已连接" : "本地演示模式"}
                </span>
              </div>
              <textarea
                id="chatComposerInput"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                rows={2}
                placeholder="输入任务，或继续追问…"
                aria-label="发送消息"
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void sendMessage(input);
                  }
                }}
              />
              <div className="composer-actions">
                <div>
                  <button
                    className={"icon-button" + (listening ? " active" : "")}
                    type="button"
                    aria-label="语音输入"
                    title="语音输入"
                    onClick={toggleVoice}
                  >
                    <Icon name="mic" size={18} />
                  </button>
                  <button
                    className="icon-button"
                    type="button"
                    title="使用提示词"
                    onClick={() =>
                      setInput(PROMPT_SUGGESTIONS[Math.floor(Math.random() * PROMPT_SUGGESTIONS.length)])
                    }
                  >
                    <Icon name="wand-sparkles" size={18} />
                  </button>
                </div>
                <div className="composer-submit-group">
                  {generating ? (
                    <button className="stop-button" type="button" onClick={stopGeneration}>
                      <Icon name="circle-stop" size={15} /> 停止
                    </button>
                  ) : null}
                  <button
                    className="send-button"
                    type="submit"
                    aria-label="发送消息"
                    disabled={generating || !input.trim()}
                  >
                    <Icon name="arrow-up" size={18} />
                  </button>
                </div>
              </div>
            </form>
            <p className="composer-footnote">
              Agent 可能会出错，请核对关键数据；回答会标注工具轨迹、参考来源与词面证据支撑度。
            </p>
          </div>
        </section>

        <aside className="chat-context-panel">
          <div className="context-head">
            <span className="section-kicker">AGENT CONTEXT</span>
            <h2>运行上下文</h2>
          </div>
          <div className="context-agent-card">
            <span className="agent-avatar">
              <Icon name="sparkles" size={21} />
            </span>
            <div>
              <strong>{teamMode ? "四角色协作团队" : "NEXA 通用助理"}</strong>
              <StatusBadge label="在线" tone="ready" />
            </div>
          </div>
          <div className="context-block">
            <div className="context-block-head">
              <span>可用能力</span>
              <strong>4</strong>
            </div>
            <div className="capability-list">
              <span>
                <i className="mint">
                  <Icon name="brain" size={15} />
                </i>
                <span>
                  <strong>任务规划</strong>
                  <small>自动拆解复杂目标</small>
                </span>
              </span>
              <span>
                <i className="blue">
                  <Icon name="database" size={15} />
                </i>
                <span>
                  <strong>混合 RAG</strong>
                  <small>{health?.ragChunks ?? 35} 个索引块</small>
                </span>
              </span>
              <span>
                <i className="coral">
                  <Icon name="plug" size={15} />
                </i>
                <span>
                  <strong>工具调用</strong>
                  <small>{health?.mcpTools ?? 7} 个可执行工具</small>
                </span>
              </span>
              <span>
                <i className="violet">
                  <Icon name="shield-check" size={15} />
                </i>
                <span>
                  <strong>安全护栏</strong>
                  <small>注入检测 + PII 脱敏</small>
                </span>
              </span>
            </div>
          </div>
          <div className="context-block">
            <div className="context-block-head">
              <span>证据支撑度</span>
              <strong>
                {lastAssistant?.grounding
                  ? Math.round(lastAssistant.grounding.lexicalSupport * 100) + "%"
                  : "—"}
              </strong>
            </div>
            <p className="context-note">
              回答完成后会按参考来源计算引用覆盖率与词面支撑度，帮助识别可能的无依据表述。
            </p>
          </div>
        </aside>
      </div>
    </div>
  );
}
