import type {
  ApprovalAction,
  AudioTranscription,
  AuditVerifyResult,
  EvidenceBundle,
  EvidenceVerifyResult,
  HealthInfo,
  KnowledgeDeleteResult,
  KnowledgeDoc,
  McpManifest,
  MeasuredRoi,
  ModelConfigView,
  MultimodalFusionResult,
  PrivacyExportResult,
  RagCompareResult,
  RagEvaluation,
  RagQueryResult,
  RedTeamResult,
  RunRecord,
  SafetyScanResult,
  TaskItem,
  ToolPolicyManifest,
  VisionAnalysis,
  VisionFeatures,
  WorkflowState,
} from "../types";

interface ErrorPayload {
  ok?: boolean;
  error?: string;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  let data: unknown = null;
  try {
    data = await response.json();
  } catch {
    // Fall through to HTTP status error below.
  }
  if (!response.ok) {
    const message = (data as ErrorPayload | null)?.error || "请求失败（HTTP " + response.status + "）";
    throw new Error(message);
  }
  if (data && typeof data === "object" && "ok" in data && (data as ErrorPayload).ok === false) {
    throw new Error((data as ErrorPayload).error || "请求失败");
  }
  return data as T;
}

function postJson<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  return request<T>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
}

export function getHealth(): Promise<HealthInfo> {
  return request<HealthInfo>("/api/health");
}

export function getModelConfig(): Promise<ModelConfigView> {
  return request<ModelConfigView>("/api/config/model");
}

export function saveModelConfig(payload: {
  baseUrl: string;
  model: string;
  visionModel: string;
  audioModel?: string;
  embeddingModel: string;
  apiKey?: string;
}): Promise<ModelConfigView> {
  return postJson<ModelConfigView>("/api/config/model", payload);
}

export function queryRag(query: string, limit = 4): Promise<RagQueryResult> {
  return postJson<RagQueryResult>("/api/rag/query", { query, limit });
}

export function evaluateRag(): Promise<RagEvaluation> {
  return request<RagEvaluation>("/api/rag/evaluate");
}

export function scanSafety(text: string): Promise<SafetyScanResult> {
  return postJson<SafetyScanResult>("/api/safety/scan", { text });
}

export function getMcpManifest(): Promise<McpManifest> {
  return request<McpManifest>("/api/mcp/manifest");
}

export function callMcpRpc<T = unknown>(payload: unknown): Promise<T> {
  return postJson<T>("/api/mcp/jsonrpc", payload);
}

export function analyzeImage(payload: {
  name: string;
  size: number;
  hint?: string;
  dataUrl: string;
  features: VisionFeatures;
}): Promise<VisionAnalysis> {
  return postJson<VisionAnalysis>("/api/multimodal/analyze", payload);
}

export function listKnowledge(): Promise<{
  ok: boolean;
  documents: KnowledgeDoc[];
  documentCount: number;
  chunkCount: number;
}> {
  return request("/api/knowledge/list");
}

export function ingestKnowledge(payload: { title: string; type: string; content: string }): Promise<{
  ok: boolean;
  document: KnowledgeDoc;
  duplicate: boolean;
  documentsCount: number;
  chunks: number;
  persisted: boolean;
}> {
  return postJson("/api/knowledge/ingest", payload);
}

export function ingestKnowledgeUrl(url: string): Promise<{
  ok: boolean;
  document: KnowledgeDoc;
  duplicate: boolean;
  documentsCount: number;
  chunks: number;
  persisted: boolean;
  sourceUrl: string;
}> {
  return postJson("/api/knowledge/ingest-url", { url });
}

export function verifyEvidenceBundle(bundle: EvidenceBundle): Promise<EvidenceVerifyResult> {
  return postJson<EvidenceVerifyResult>("/api/evidence/verify", { bundle });
}

export function planWorkflow(
  goal: string,
  signal?: AbortSignal,
): Promise<{
  ok: boolean;
  mode: "llm" | "demo";
  goal: string;
  nodes: WorkflowState["nodes"];
}> {
  return postJson("/api/workflow/plan", { goal }, signal);
}

export async function runDirectAgent(payload: {
  messages: Array<{ role: "user" | "assistant"; content: string }>;
}): Promise<{
  ok: boolean;
  mode: "llm" | "demo";
  content: string;
  plan: string[];
  toolTrace: Array<{ label: string; detail: string; status: "done" | "error" | "running" }>;
  sources: Array<{ id: string; title: string; type: string }>;
}> {
  return postJson("/api/agent/run", payload);
}

export function listRuntimeTasks(): Promise<{ ok: boolean; tasks: TaskItem[]; total: number }> {
  return request("/api/tasks");
}

export function createRuntimeTask(payload: {
  title: string;
  description?: string;
  owner?: string;
  due?: string;
  column?: TaskItem["column"];
  progress?: number;
}): Promise<{ ok: boolean; task: TaskItem }> {
  return postJson("/api/tasks", payload);
}

export function updateRuntimeTask(
  id: string,
  payload: { column: TaskItem["column"] },
): Promise<{ ok: boolean; task: TaskItem }> {
  return postJson("/api/tasks/update", { id, ...payload });
}

export function listApprovals(): Promise<{ ok: boolean; approvals: ApprovalAction[] }> {
  return request("/api/approvals");
}

export function decideApproval(
  id: string,
  decision: "approved" | "rejected",
): Promise<{ ok: boolean; approval: ApprovalAction }> {
  return postJson("/api/approvals/decision", { id, decision });
}

export function transcribeAudio(payload: {
  name: string;
  dataUrl: string;
  language?: string;
}): Promise<AudioTranscription> {
  return postJson("/api/audio/transcribe", payload);
}

export function fuseMultimodal(payload: {
  image?: VisionAnalysis | null;
  video?: { scene?: string; frames?: number; insights?: string[]; mode?: string } | null;
  audio?: { text?: string; mode?: string; confidence?: number } | null;
  question?: string;
}): Promise<MultimodalFusionResult> {
  return postJson("/api/multimodal/fuse", payload);
}

export function compareRag(query: string, limit = 4): Promise<RagCompareResult> {
  return postJson<RagCompareResult>("/api/rag/compare", { query, limit });
}

export function listRuntimeRuns(): Promise<{ ok: boolean; runs: RunRecord[]; total: number }> {
  return request("/api/runs");
}

export function clearRuntimeRuns(): Promise<{ ok: boolean; removed: number; persisted: boolean }> {
  return postJson("/api/runs/clear", {});
}

export function getToolPolicies(): Promise<ToolPolicyManifest> {
  return request("/api/tools/policy");
}

export function deleteKnowledge(id: string): Promise<KnowledgeDeleteResult> {
  return postJson("/api/knowledge/delete", { id });
}

export function exportUserData(): Promise<PrivacyExportResult> {
  return request("/api/privacy/export");
}

export function verifyAuditChain(): Promise<AuditVerifyResult> {
  return request("/api/audit/verify");
}

export function runRedTeam(): Promise<RedTeamResult> {
  return request("/api/safety/redteam");
}

export function getMeasuredRoi(baseline = 12): Promise<MeasuredRoi> {
  return request("/api/roi/measured?baseline=" + encodeURIComponent(String(baseline)));
}
