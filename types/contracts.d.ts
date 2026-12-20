/**
 * NEXA Agent Workspace — TypeScript 类型契约
 * ---------------------------------------------------------------------------
 * 项目采用零构建的渐进式类型方案：核心数据模型既在本文件集中声明，也在
 * 源码中以 JSDoc 形式标注。配合 tsconfig.json 的 checkJs，让原生 JS 获得
 * 与 TypeScript 等价的静态类型检查，同时保留零依赖、直接运行的部署优势。
 *
 * 使用约定：JS 文件通过 JSDoc typedef 从本文件按需导入类型；
 * 全局 Window 扩展在本文件 declare global 中统一声明。
 */

// ===========================================================================
// 基础模型
// ===========================================================================

/** 对话消息角色 */
export type MessageRole = "user" | "assistant" | "system";

/** 单条对话消息 */
export interface ChatMessage {
  role: MessageRole;
  content: string;
  /** LLM Tool Calling 原生字段，可选 */
  tool_calls?: Array<Record<string, unknown>>;
}

/** Agent 运行模式 */
export type RuntimeMode = "demo" | "llm" | "demo-fallback";

/** 多智能体角色交接记录 */
export interface HandoffTrace {
  from: string;
  to: string;
  task: string;
  status: "running" | "done";
  output?: string;
}

/** Reviewer Agent 的审查结论 */
export interface AgentReview {
  gaps: string[];
  score: number;
  passed: boolean;
}

/** 工具执行轨迹的单个节点 */
export interface ToolTrace {
  name: string;
  label: string;
  detail: string;
  status: "done" | "error" | "running";
}

/** RAG 召回的证据块 */
export interface SourceRef {
  id: string;
  title: string;
  type: string;
  score?: number;
}

/** 安全检查结果 */
export interface SafetyRisk {
  type?: "injection" | "pii";
  label: string;
  severity: "high" | "medium" | "low" | string;
  action: string;
}

/** 安全扫描完整结果（ai-core.scanSafety 返回） */
export interface SafetyScanResult {
  safe: boolean;
  risks: SafetyRisk[];
  masked: string;
  summary: string;
}

/** 对外暴露的安全视图（done 事件） */
export interface SafetyResult {
  blocked: boolean;
  risks: SafetyRisk[];
}

/** Agent 回复结构（SSE done 事件与 run 端点统一契约） */
export interface AgentReply {
  mode: RuntimeMode;
  content: string;
  plan: string[];
  toolTrace: ToolTrace[];
  sources: SourceRef[];
  safety?: SafetyResult;
  model?: string;
  handoffs?: HandoffTrace[];
  review?: AgentReview;
}

/** SSE 事件联合类型 */
export type StreamEvent =
  | { event: "meta"; data: { mode: RuntimeMode; model: string } }
  | { event: "plan"; data: string[] }
  | { event: "trace"; data: ToolTrace }
  | { event: "sources"; data: SourceRef[] }
  | { event: "handoff"; data: HandoffTrace }
  | { event: "review"; data: AgentReview }
  | { event: "note"; data: { role: string; text: string } }
  | { event: "delta"; data: { text: string } }
  | { event: "done"; data: Partial<AgentReply> }
  | { event: "error"; data: { message: string } };

// ===========================================================================
// RAG 子系统
// ===========================================================================

/** 知识库原始文档 */
export interface RagDocument {
  id: string;
  title: string;
  type: string;
  updated?: string;
  content: string;
}

/** 切分后的索引块 */
export interface RagChunk {
  id: string;
  docId: string;
  title: string;
  type: string;
  index: number;
  content: string;
}

/** 带权重的 TF 向量条目 */
export interface WeightedVector {
  vector: Map<string, number>;
  norm: number;
}

/** buildRagIndex 返回的索引结构 */
export interface RagIndex {
  chunks: RagChunk[];
  vectors: WeightedVector[];
  termFreqs: Array<Map<string, number>>;
  lengths: number[];
  avgLength: number;
  idf: Map<string, number>;
  docFreq: Map<string, number>;
  total: number;
}

/** ragQuery 单条召回结果 */
export interface RetrievedChunk extends RagChunk {
  score: number;
  similarity: number;
  bm25: number;
  embeddingSimilarity?: number;
  coverage: number;
  rank: number;
  snippet: string;
  retrievalMode?: string;
  mmrScore?: number;
  diversityPenalty?: number;
  matchedQueries?: number;
  rrfScore?: number;
}

/** RAG 检索流程轨迹节点 */
export interface RagTraceStep {
  step: string;
  label: string;
  detail: string;
}

/** ragQuery 完整返回 */
export interface RagQueryResult {
  query: string;
  tokens: string[];
  retrieved: RetrievedChunk[];
  context: string;
  trace: RagTraceStep[];
  retrievalMode: "bm25+tfidf-hybrid" | "embedding+bm25-hybrid" | string;
  embeddingActive: boolean;
}

/** RAG 离线评测的单条结果 */
export interface RagEvalRow {
  query: string;
  expected: string[];
  topDoc: string | null;
  firstRank: number;
  hit: boolean;
  hitsAt3: boolean;
  recall: number;
  reciprocalRank: number;
  ndcg: number;
  topScore: number;
  retrievalMode: string;
}

/** RAG 离线评测完整结果 */
export interface RagEvaluation {
  ok: true;
  queries: number;
  chunkCount: number;
  documentCount: number;
  engine: "bm25+tfidf-hybrid" | "embedding+bm25-hybrid" | string;
  embeddingActive: boolean;
  embeddingModel: string;
  latencyMs: number;
  metrics: {
    hitRate: number;
    hitRateAt3: number;
    mrr: number;
    recallAt5: number;
    ndcgAt5: number;
  };
  rows: RagEvalRow[];
}

// ===========================================================================
// 多模态 & 配置
// ===========================================================================

/** 视觉分析提取的像素特征 */
export interface VisionFeatures {
  width: number;
  height: number;
  brightness: number;
  colorCount: number;
  edgeDensity: number;
  whiteRatio: number;
  saturation?: number;
  horizontalRatio?: number;
}

/** 多模态视觉分析结果 */
export interface VisionAnalysis {
  scene: string;
  labels: string[];
  confidence: number;
  size: string;
  insights: string[];
  pipeline: string[];
  note: string;
  mode: "model-vision" | "local-pixels" | "no-input";
  features?: VisionFeatures;
}

/** 运行时模型配置视图（密钥永不回传） */
export interface ModelConfigView {
  configured: boolean;
  baseUrl: string;
  model: string;
  visionModel: string;
  embeddingModel: string;
  embeddingsConfigured: boolean;
  retrievalMode: string;
  keyMasked: string;
  mode?: RuntimeMode;
}

// ===========================================================================
// 意图引擎（前后端共享）
// ===========================================================================

/** 命中的意图维度 */
export interface DetectedIntent {
  key: string;
  label: string;
}

/** 意图引擎返回的演示回复 */
export interface DemoReply {
  content: string;
  toolTrace: ToolTrace[];
  sources: SourceRef[];
  plan: string[];
  intents: string[];
  mode?: "demo";
}

// ===========================================================================
// MCP
// ===========================================================================

/** MCP 工具定义 */
export interface McpTool {
  name: string;
  description: string;
}

/** MCP Server 定义 */
export interface McpServer {
  id: string;
  name: string;
  transport: "stdio" | "streamable-http" | "sse" | string;
  status: "connected" | "standby" | string;
  description: string;
  tools: McpTool[];
  resources: string[];
  uptime: string;
}

/** MCP manifest 返回 */
export interface McpManifest {
  protocolVersion: string;
  serverCount: number;
  toolCount: number;
  servers: McpServer[];
}

// ===========================================================================
// 前端 UI
// ===========================================================================

/** 页面区块标题配置 */
export interface SectionHeader {
  eyebrow: string;
  title: string;
  subtitle?: string;
  description?: string;
  actions: string;
  compact?: boolean;
  iconName?: string;
  body?: string;
  footer?: string;
  size?: string;
}

/** 前端暴露给 AI 能力模块的宿主接口 */
export interface NexaAppBridge {
  refresh: () => void;
  toast: (title: string, detail: string, tone?: "success" | "warning" | "neutral") => void;
  setView: (view: string, options?: { silent?: boolean }) => void;
}

/** AI 能力模块（capabilities.js）暴露的渲染契约 */
export interface NexaCapabilitiesBridge {
  renderers: Record<string, () => string>;
  handleAction: (action: string, element: HTMLElement) => void;
  onRender: (view: string) => void;
}

/** 演示回复引擎全局接口 */
export interface NexaDemoReplyBridge {
  createDemoReply: (prompt: string) => DemoReply;
  detectIntents: (prompt: string) => DetectedIntent[];
  INTENTS: Array<DetectedIntent & { re: RegExp }>;
}

// ===========================================================================
// 全局 Window 扩展
// ===========================================================================

declare global {
  interface Window {
    NEXA_APP: NexaAppBridge;
    NEXA_CAPABILITIES?: NexaCapabilitiesBridge;
    NEXA_DEMO_REPLY?: NexaDemoReplyBridge;
    lucideIcon: (name: string, size?: number, className?: string) => string;
    /** 部分浏览器语音识别 API 前缀实现 */
   webkitSpeechRecognition?: unknown;
  }
}

// 使本文件被识别为模块（declare global 生效的前提）
export {};
