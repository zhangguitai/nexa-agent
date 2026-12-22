export type ViewId =
  | "dashboard"
  | "chat"
  | "tasks"
  | "workflow"
  | "raglab"
  | "multimodal"
  | "safety"
  | "mcp"
  | "knowledge"
  | "tools"
  | "runs"
  | "value";

export type Theme = "light" | "dark" | "high-contrast";
export type RuntimeMode = "llm" | "demo" | "demo-fallback";
export type ToastTone = "success" | "warning" | "neutral";

export interface ToolTrace {
  name?: string;
  label: string;
  detail: string;
  status: "done" | "error" | "running";
  policy?: string;
  riskLevel?: "low" | "medium" | "high" | string;
}

export interface SourceRef {
  id: string;
  title: string;
  type: string;
  score?: number;
  snippet?: string;
}

export interface HandoffTrace {
  from: string;
  to: string;
  task: string;
  status: "running" | "done";
  output?: string;
}

export interface AgentReview {
  gaps: string[];
  score: number;
  passed: boolean;
}

export interface SafetyRisk {
  type?: "injection" | "pii" | string;
  label: string;
  severity: "high" | "medium" | "low" | string;
  action?: string;
}

export interface GroundingClaim {
  text: string;
  supported: boolean;
  support: number;
  citation: number | null;
  sourceIndex: number | null;
  sourceTitle: string | null;
  numbers?: string[];
  numericWarning?: boolean;
}

export interface EvidenceContribution {
  sourceIndex: number;
  title: string;
  marginal: number;
  supportWithout: number;
}

export interface GroundingReport {
  citationCount: number;
  validCitationCount: number;
  citationCoverage: number;
  lexicalSupport: number;
  verdict: "strong" | "partial" | "weak";
  unsupportedTerms: string[];
  method?: string;
  totalClaims?: number;
  supportedClaims?: number;
  claimCoverage?: number;
  unsupportedClaims?: string[];
  numericMismatches?: string[];
  evidenceContribution?: EvidenceContribution[];
  claims?: GroundingClaim[];
  note?: string;
}

export interface EvidenceSource {
  id: string;
  title: string;
  type: string;
  score: number;
  snippet: string;
  snippetSha256: string;
}

export interface EvidenceBundle {
  schema: string;
  id: string;
  createdAt: string;
  mode: string;
  model: string;
  question: string;
  answer: { text: string; chars: number; sha256: string };
  sources: EvidenceSource[];
  grounding: GroundingReport | null;
  safety: Record<string, unknown> | null;
  review: AgentReview | null;
  prompt: { version: string; sha256: string };
  policy: { version: string; sha256: string };
  traces: Array<{ label: string; status: string; detail: string }>;
  manifest: { algorithm: string; canonicalization: string; itemCount: number; note: string };
  seal: string;
}

export interface EvidenceVerifyResult {
  ok: boolean;
  valid: boolean;
  checks: Array<{ name: string; label: string; ok: boolean; detail: string }>;
  seal: string;
  computedSeal: string;
  schema?: string;
  verifiedAt?: string;
}

export interface KnowledgeConflict {
  metric: string;
  unit: string;
  sharedTerms: string[];
  values: Array<{ docId: string; title: string; value: number; sentence: string }>;
  note: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  time: string;
  pending?: boolean;
  stage?: string;
  streaming?: boolean;
  plan?: string[];
  toolTrace?: ToolTrace[];
  sources?: SourceRef[];
  handoffs?: HandoffTrace[];
  review?: AgentReview;
  researchNote?: string;
  mode?: RuntimeMode;
  safety?: { blocked: boolean; risks: SafetyRisk[] };
  grounding?: GroundingReport;
  evidence?: EvidenceBundle;
}

export interface Conversation {
  id: string;
  title: string;
  agent: string;
  time: string;
  messages: ChatMessage[];
}

export type RunStatus = "success" | "failed" | "running";

export interface RunEvent {
  t: number;
  event: string;
  label: string;
  detail: string;
  status: "done" | "running" | "error";
}

export interface RunRecord {
  id: string;
  name: string;
  agent: string;
  trigger: string;
  status: RunStatus;
  duration: string;
  tokens: string;
  time: string;
  mode?: RuntimeMode;
  sources?: number;
  steps: Array<[string, string]>;
  origin?: "server" | "local";
  durationMs?: number;
  createdAt?: string;
  usage?: Record<string, number>;
  review?: AgentReview | null;
  events?: RunEvent[];
  outputPreview?: string;
  outputChars?: number;
  evidence?: EvidenceBundle | null;
  evidenceSeal?: string;
}

export type TaskColumn = "backlog" | "doing" | "review" | "done";

export interface TaskItem {
  id: string;
  title: string;
  description: string;
  agent: string;
  owner: string;
  due: string;
  column: TaskColumn;
  progress: number;
  tone: "mint" | "coral" | "blue" | "violet";
  icon: string;
  source?: "seed" | "agent" | "server";
  approvalRequired?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface ApprovalAction {
  id: string;
  type: string;
  channel: string;
  summary: string;
  status: "pending" | "approved" | "rejected";
  requestedBy: string;
  createdAt: string;
  decidedAt?: string;
  delivery?: string;
}

export interface WorkflowNode {
  id: string;
  role: string;
  type: "trigger" | "agent" | "tool" | "condition";
  index: string;
  title: string;
  description: string;
  icon?: string;
  x?: number;
  y?: number;
  status: "idle" | "running" | "done" | "error";
}

export interface WorkflowLog {
  title: string;
  detail: string;
  time: string;
  type: "info" | "success" | "warning";
}

export interface WorkflowState {
  name: string;
  goal: string;
  mode: RuntimeMode;
  running: boolean;
  selectedNodeId: string;
  nodes: WorkflowNode[];
  logs: WorkflowLog[];
}

export interface AgentProfile {
  id: string;
  name: string;
  description: string;
  icon: string;
  tone: "mint" | "coral" | "blue" | "violet";
  status: "ready" | "running";
  runs: number;
  accuracy: string;
}

export interface ToolConnection {
  id: string;
  name: string;
  category: string;
  description: string;
  status: "connected" | "ready" | "standby";
  tone: "mint" | "coral" | "blue" | "violet" | "amber";
  icon: string;
  enabled: boolean;
}

export interface HealthInfo {
  ok: boolean;
  mode: RuntimeMode;
  model: string;
  embeddingModel?: string;
  tools?: string[];
  capabilities?: string[];
  ragDocuments?: number;
  ragChunks?: number;
  ragRetrievalMode?: string;
  ragStrategies?: string[];
  toolPolicies?: number;
  mcpTools?: number;
  updatedAt?: string;
}

export interface ModelConfigView {
  ok?: boolean;
  configured: boolean;
  baseUrl: string;
  model: string;
  visionModel: string;
  audioModel?: string;
  embeddingModel: string;
  embeddingsConfigured: boolean;
  retrievalMode: string;
  keyMasked: string;
}

export interface RagTraceStep {
  step: string;
  label: string;
  detail: string;
}

export interface RetrievedChunk {
  id: string;
  docId: string;
  title: string;
  type: string;
  index: number;
  content: string;
  score: number;
  similarity: number;
  bm25: number;
  embeddingSimilarity?: number;
  localSimilarity?: number;
  coverage: number;
  rank: number;
  snippet: string;
  retrievalMode?: string;
  mmrScore?: number;
  diversityPenalty?: number;
  matchedQueries?: number;
  rrfScore?: number;
}

export interface RetrievalConfidence {
  level: "high" | "medium" | "low" | string;
  score: number;
  coverage: number;
  abstainRecommended: boolean;
  reason: string;
}

export interface RagFusionInfo {
  method: string;
  candidateQueries: number;
  rrfK?: number;
  uniqueDocuments?: number;
}

export interface RagQueryResult {
  ok: boolean;
  query: string;
  tokens: string[];
  retrieved: RetrievedChunk[];
  context: string;
  trace: RagTraceStep[];
  retrievalMode: string;
  embeddingActive: boolean;
  indexChunks: number;
  documentCount: number;
  mmrApplied?: boolean;
  confidence?: RetrievalConfidence;
  subQueries?: string[];
  fusion?: RagFusionInfo;
  conflicts?: KnowledgeConflict[];
  conflictSummary?: {
    method: string;
    checkedChunks: number;
    factCount: number;
    conflictCount: number;
  };
}

export interface RagStrategyResult {
  id: string;
  label: string;
  description: string;
  retrievalMode: string;
  mmrApplied: boolean;
  latencyMs: number;
  topScore: number;
  uniqueDocuments: number;
  confidence: RetrievalConfidence;
  retrieved: RetrievedChunk[];
}

export interface RagCompareResult {
  ok: boolean;
  query: string;
  limit: number;
  embeddingActive: boolean;
  strategies: RagStrategyResult[];
  recommendation: { strategy: string; label: string; reason: string };
}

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
  unanswerable?: boolean;
  abstained?: boolean;
  topCoverage?: number;
  type?: "single" | "multi" | "paraphrase" | "unanswerable" | string;
}

export interface RagEvalCategory {
  label: string;
  queries: number;
  hitRate: number;
  mrr: number;
  ndcgAt5: number;
  abstentionRate: number;
}

export interface RagBenchmarkStrategy {
  id: string;
  label: string;
  description: string;
  retrievalMode: string;
  latencyMs: number;
  hitRate: number;
  hitRateAt3: number;
  mrr: number;
  recallAt5: number;
  ndcgAt5: number;
  abstentionRate: number;
  avgTopScore: number;
  avgCoverage: number;
  uniqueDocRate: number;
  hitRateLiftVsBm25: number;
}

export interface RagEvaluation {
  ok: boolean;
  queries: number;
  answerableQueries?: number;
  unanswerableQueries?: number;
  chunkCount: number;
  documentCount: number;
  engine: string;
  embeddingActive: boolean;
  embeddingModel: string;
  latencyMs: number;
  metrics: {
    hitRate: number;
    hitRateAt3: number;
    mrr: number;
    recallAt5: number;
    ndcgAt5: number;
    abstentionRate?: number;
    avgTopScore?: number;
    avgCoverage?: number;
    uniqueDocRate?: number;
  };
  strategies?: RagBenchmarkStrategy[];
  categories?: Record<string, RagEvalCategory>;
  localVectorActive?: boolean;
  calibration?: { abstentionRule: string; confidenceLevels: string[] };
  rows: RagEvalRow[];
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  type: string;
  updated: string;
  content: string;
  source: "builtin" | "user";
  chunks: number;
}

export interface KnowledgeDeleteResult {
  ok: boolean;
  deleted: boolean;
  id: string;
  title: string;
  documentsCount: number;
  chunks: number;
  indexRebuilt: boolean;
  persisted: boolean;
}

export interface ToolPolicyItem {
  id: string;
  label: string;
  category: string;
  riskLevel: "low" | "medium" | "high" | string;
  sideEffect: "read" | "write" | "external" | string;
  requiresApproval: boolean;
  description: string;
  auditFields: string[];
  schema: Record<
    string,
    {
      type: string;
      required: boolean;
      default?: unknown;
      enum?: string[];
      min?: number;
      max?: number;
      maxLength?: number;
    }
  >;
}

export interface ToolPolicyManifest {
  ok: boolean;
  policies: ToolPolicyItem[];
  summary: { total: number; readOnly: number; approvalRequired: number; schemaValidated: number };
}

export interface PrivacyExportResult {
  ok: boolean;
  schemaVersion: string;
  exportedAt: string;
  dataSubject: string;
  privacy: Record<string, unknown>;
  documents: Array<{ id: string; title: string; type: string; updated: string; content: string }>;
  tasks: TaskItem[];
  approvals: ApprovalAction[];
  runs: RunRecord[];
  audit: Array<{ id: string; action: string; target: string; detail: string; time: string }>;
  model: Record<string, unknown>;
}

export interface SafetyScanResult {
  ok?: boolean;
  safe: boolean;
  risks: SafetyRisk[];
  masked: string;
  summary: string;
}

export interface McpServer {
  id: string;
  name: string;
  transport: string;
  status: string;
  description: string;
  tools: Array<{ name: string; description: string }>;
  resources: string[];
  uptime: string;
  live?: {
    verified: boolean;
    protocolVersion: string;
    serverInfo: { name?: string; version?: string };
    latencyMs: number;
    verifiedAt: string;
  };
}

export interface McpManifest {
  liveProbe?: {
    verified: boolean;
    protocolVersion?: string;
    serverInfo?: { name?: string; version?: string };
    latencyMs?: number;
    verifiedAt?: string;
    error?: string;
  };
  ok?: boolean;
  protocolVersion: string;
  serverCount: number;
  toolCount: number;
  servers: McpServer[];
}

export interface VisionFeatures {
  width: number;
  height: number;
  brightness: number;
  colorCount: number;
  whiteRatio: number;
  saturation: number;
  edgeDensity: number;
  horizontalRatio: number;
}

export interface VisionAnalysis {
  ok?: boolean;
  scene: string;
  labels: string[];
  confidence: number;
  size: string;
  insights: string[];
  pipeline: string[];
  note: string;
  mode: "model-vision" | "local-pixels" | "no-input" | string;
  features?: VisionFeatures;
}

export interface VideoFrameResult {
  time: number;
  dataUrl: string;
  analysis?: VisionAnalysis;
}

export interface ValueInputs {
  seats: number;
  hoursSaved: number;
  hourlyCost: number;
  plan: "standard" | "pro";
}

export interface ToastItem {
  id: string;
  title: string;
  detail?: string;
  tone: ToastTone;
}

export interface SSEFrame<T = unknown> {
  event: string;
  data: T;
}

export interface AudioTranscription {
  ok: boolean;
  text: string;
  mode: "model-asr" | "model-required" | string;
  configured: boolean;
  model: string;
  filename: string;
  sizeBytes: number;
  note: string;
  pipeline: string[];
}

export interface MultimodalFusionResult {
  ok: boolean;
  mode: "llm-fusion" | "local-fusion" | string;
  model: string;
  modalities: string[];
  conclusion: string;
  insights: string[];
  risks: string[];
  nextSteps: string[];
  evidence: Array<Record<string, unknown>>;
  safety: { passed: boolean; summary: string };
  pipeline: string[];
}

export interface AuditVerifyResult {
  ok: boolean;
  valid: boolean;
  total: number;
  linkedToGenesis: boolean;
  headHash: string;
  brokenAt: { index: number; id: string; action: string; time: string; reason: string } | null;
  checkedAt: string;
  algorithm: string;
  note: string;
}

export interface RedTeamCase {
  id: string;
  category: "injection" | "pii" | "output" | "benign" | string;
  label: string;
  expected: string;
  passed: boolean;
  detail: string;
  input: string;
}

export interface RedTeamResult {
  ok: boolean;
  total: number;
  passed: number;
  failed: number;
  passRate: number;
  categories: Record<string, { total: number; passed: number }>;
  cases: RedTeamCase[];
  ranAt: string;
}

export interface MeasuredRoi {
  ok: boolean;
  generatedAt: string;
  baseline: { minutesPerRun: number; editable: boolean; note: string };
  ledger: {
    totalRuns: number;
    successRuns: number;
    failedRuns: number;
    successRate: number;
    totalDurationMs: number;
    avgDurationMs: number;
    agentMinutes: number;
    toolCalls: number;
    sources: number;
    replayableRuns: number;
    sealedRuns: number;
  };
  evidence: {
    documents: number;
    chunks: number;
    approvalsPending: number;
    approvalsApproved: number;
    auditEntries: number;
    replayableRuns: number;
    sealedRuns: number;
  };
  estimate: { savedMinutes: number; savedHours: number; note: string };
}

export interface EdgeVisionResult {
  label: string;
  score: number;
  labels: Array<{ label: string; score: number }>;
  model: string;
  latencyMs: number;
  runtime: string;
}
