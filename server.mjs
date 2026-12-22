import { createServer } from "node:http";
import { lookup } from "node:dns/promises";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { extname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, gzipSync } from "node:zlib";
import {
  buildRagIndex,
  denseCosine,
  ragQuery,
  fuseRetrievalResults,
  splitQueryIntoSubqueries,
  calibrateRetrieval,
  scanSafety,
  scanOutputSafety,
  createOutputStreamGuard,
  detectKnowledgeConflicts,
  verifyGroundedness,
  runRedTeamSuite,
  mcpManifest,
  MCP_SERVERS,
} from "./lib/ai-core.mjs";
import { BUILTIN_KNOWLEDGE, RAG_EVAL_SET } from "./lib/knowledge-base.mjs";
import { createEvidenceBundle, verifyEvidenceBundle, sha256Hex } from "./lib/evidence.mjs";
import { validateExternalUrl, isPrivateAddress, htmlToReadableText } from "./lib/url-safety.mjs";
import { createDemoReply } from "./lib/demo-reply.mjs";
import { enforceToolPolicy, toolPolicyManifest, getToolPolicy } from "./lib/tool-policy.mjs";
import { probeStdioMcp, callStdioMcpToolRaw, requestStdioMcp } from "./lib/mcp-client.mjs";

const ROOT = fileURLToPath(new URL(".", import.meta.url));

function loadDotEnv() {
  const envPath = join(ROOT, ".env");
  if (!existsSync(envPath)) return;

  const text = requireText(envPath);
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator < 1) continue;
    const key = line.slice(0, separator).trim();
    let value = line.slice(separator + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = value;
  }
}

function requireText(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

loadDotEnv();

const PORT = Number(process.env.PORT || 4173);
const EMBEDDING_CACHE = { key: "", vectors: null, pending: null, error: "" };

function invalidateEmbeddingCache() {
  EMBEDDING_CACHE.key = "";
  EMBEDDING_CACHE.vectors = null;
  EMBEDDING_CACHE.pending = null;
  EMBEDDING_CACHE.error = "";
}
// Model access stays server-side so API keys are never exposed to the browser.
const CONFIG = {
  apiKey: process.env.LLM_API_KEY || "",
  baseUrl: (process.env.LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, ""),
  model: process.env.LLM_MODEL || "gpt-4.1-mini",
  visionModel: process.env.LLM_VISION_MODEL || "",
  audioModel: process.env.LLM_AUDIO_MODEL || "whisper-1",
  embeddingModel: process.env.LLM_EMBEDDING_MODEL || "",
};

// 运行时配置：支持在页面中填入密钥即时切换模型，密钥仅存服务端内存、不落盘、不回传前端。
function modelConfigView() {
  return {
    configured: Boolean(CONFIG.apiKey),
    baseUrl: CONFIG.baseUrl,
    model: CONFIG.model,
    visionModel: CONFIG.visionModel || CONFIG.model,
    audioModel: CONFIG.audioModel,
    embeddingModel: CONFIG.embeddingModel || "",
    embeddingsConfigured: Boolean(CONFIG.apiKey && CONFIG.embeddingModel),
    retrievalMode:
      CONFIG.apiKey && CONFIG.embeddingModel
        ? "embedding+bm25-local-vector-hybrid"
        : "bm25+tfidf+local-vector-hybrid",
    keyMasked: CONFIG.apiKey ? `${CONFIG.apiKey.slice(0, 3)}••••${CONFIG.apiKey.slice(-4)}` : "",
  };
}

function applyModelConfig(payload) {
  if (typeof payload.baseUrl === "string" && payload.baseUrl.trim()) {
    CONFIG.baseUrl = payload.baseUrl.trim().replace(/\/+$/, "");
  }
  if (typeof payload.model === "string" && payload.model.trim()) {
    CONFIG.model = payload.model.trim();
  }
  if (typeof payload.visionModel === "string") {
    CONFIG.visionModel = payload.visionModel.trim();
  }
  if (typeof payload.audioModel === "string" && payload.audioModel.trim()) {
    CONFIG.audioModel = payload.audioModel.trim();
  }
  if (typeof payload.embeddingModel === "string") {
    CONFIG.embeddingModel = payload.embeddingModel.trim();
  }
  // 显式传空字符串表示清除密钥，回退 demo 模式；未传则保持。
  if (typeof payload.apiKey === "string") {
    CONFIG.apiKey = payload.apiKey.trim();
  }
  invalidateEmbeddingCache();
  return modelConfigView();
}

let KNOWLEDGE = BUILTIN_KNOWLEDGE.map((doc) => ({ ...doc, source: "builtin" }));

const USER_KNOWLEDGE_PATH = join(ROOT, "data", "user-knowledge.json");

function loadUserKnowledge() {
  if (!existsSync(USER_KNOWLEDGE_PATH)) return [];
  try {
    const parsed = JSON.parse(readFileSync(USER_KNOWLEDGE_PATH, "utf8"));
    return Array.isArray(parsed)
      ? parsed
          .filter((item) => item && item.id && item.title && item.content)
          .map((item) => ({ ...item, source: "user" }))
      : [];
  } catch (error) {
    console.warn("[Knowledge] 用户知识库文件解析失败，已忽略:", error.message);
    return [];
  }
}

function persistUserKnowledge() {
  try {
    mkdirSync(join(ROOT, "data"), { recursive: true });
    const userDocs = KNOWLEDGE.filter((doc) => doc.source === "user");
    writeFileSync(USER_KNOWLEDGE_PATH, JSON.stringify(userDocs, null, 2), "utf8");
    return true;
  } catch (error) {
    console.warn("[Knowledge] 用户知识库持久化失败，当前仅保留内存态:", error.message);
    return false;
  }
}

KNOWLEDGE = [...KNOWLEDGE, ...loadUserKnowledge()];

// ---------------------------------------------------------------------------
// 运行时动作中心：Agent 创建的任务、待审批动作和审计记录真实持久化，
// 不再用“返回一个假成功字符串”模拟工具执行。
// ---------------------------------------------------------------------------
const DATA_DIR = join(ROOT, "data");
const MCP_KNOWLEDGE_PATH = join(DATA_DIR, "mcp-knowledge.json");
const RUNTIME_STATE_PATH = join(DATA_DIR, "runtime-state.json");

function ensureDataDir() {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
}

function syncMcpKnowledgeSnapshot() {
  try {
    ensureDataDir();
    writeFileSync(
      MCP_KNOWLEDGE_PATH,
      JSON.stringify(
        KNOWLEDGE.map((doc) => ({
          id: doc.id,
          title: doc.title,
          type: doc.type,
          updated: doc.updated || "",
          content: doc.content,
          source: doc.source || "builtin",
        })),
        null,
        2,
      ),
      "utf8",
    );
    return true;
  } catch (error) {
    console.warn("[MCP] 知识快照写入失败:", error.message);
    return false;
  }
}

function loadRuntimeState() {
  const empty = { tasks: [], approvals: [], audit: [], runs: [] };
  if (!existsSync(RUNTIME_STATE_PATH)) return empty;
  try {
    const parsed = JSON.parse(readFileSync(RUNTIME_STATE_PATH, "utf8"));
    return {
      tasks: Array.isArray(parsed?.tasks) ? parsed.tasks : [],
      approvals: Array.isArray(parsed?.approvals) ? parsed.approvals : [],
      audit: Array.isArray(parsed?.audit) ? parsed.audit : [],
      runs: Array.isArray(parsed?.runs) ? parsed.runs : [],
    };
  } catch (error) {
    console.warn("[Runtime] 状态文件解析失败，使用空状态:", error.message);
    return empty;
  }
}

const RUNTIME_STATE = loadRuntimeState();

function persistRuntimeState() {
  try {
    ensureDataDir();
    writeFileSync(RUNTIME_STATE_PATH, JSON.stringify(RUNTIME_STATE, null, 2), "utf8");
    return true;
  } catch (error) {
    console.warn("[Runtime] 状态持久化失败:", error.message);
    return false;
  }
}

const AUDIT_GENESIS = "GENESIS";
const PROMPT_VERSION = "nexa-agent-2026.12";

function auditEntryHash(prevHash, entry) {
  const canonical = JSON.stringify([entry.id, entry.action, entry.target, entry.detail, entry.time]);
  return createHash("sha256").update(`${prevHash}|${canonical}`).digest("hex");
}

function appendRuntimeAudit(action, target, detail) {
  const prevHash = RUNTIME_STATE.audit[0]?.hash || AUDIT_GENESIS;
  const entry = {
    id: `AUD-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    action,
    target,
    detail,
    time: new Date().toISOString(),
    prevHash,
  };
  entry.hash = auditEntryHash(prevHash, entry);
  RUNTIME_STATE.audit.unshift(entry);
  RUNTIME_STATE.audit = RUNTIME_STATE.audit.slice(0, 200);
}

// 为历史遗留的旧审计记录补齐哈希链，不覆盖已存在的 hash/prevHash，保证篡改可被发现。
function ensureAuditChain() {
  const list = RUNTIME_STATE.audit;
  let prevHash = AUDIT_GENESIS;
  let changed = false;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const entry = list[i];
    if (!entry || typeof entry !== "object") continue;
    if (!entry.hash || entry.prevHash === undefined) {
      if (entry.prevHash === undefined) entry.prevHash = prevHash;
      if (!entry.hash) entry.hash = auditEntryHash(entry.prevHash || prevHash, entry);
      changed = true;
    }
    prevHash = entry.hash;
  }
  return changed;
}

function verifyAuditChain() {
  const list = RUNTIME_STATE.audit;
  let broken = null;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const entry = list[i];
    const expected = auditEntryHash(entry.prevHash || "", entry);
    if (expected !== entry.hash) {
      broken = { index: i, id: entry.id, action: entry.action, time: entry.time, reason: "hash_mismatch" };
      break;
    }
    const older = list[i + 1];
    if (older && entry.prevHash !== older.hash) {
      broken = {
        index: i,
        id: entry.id,
        action: entry.action,
        time: entry.time,
        reason: "prev_hash_mismatch",
      };
      break;
    }
  }
  return {
    ok: true,
    valid: !broken,
    total: list.length,
    linkedToGenesis: list.length ? list[list.length - 1].prevHash === AUDIT_GENESIS : true,
    headHash: list[0]?.hash || "",
    brokenAt: broken,
    checkedAt: new Date().toISOString(),
    algorithm: "SHA-256 hash chain",
    note: broken ? "审计链完整性校验失败，记录可能被篡改或损坏" : "全部审计记录哈希连续，未发现篡改",
  };
}

if (ensureAuditChain()) persistRuntimeState();

function formatRunDuration(ms) {
  const value = Math.max(0, Math.round(Number(ms) || 0));
  return value < 1000 ? `${value}ms` : `${(value / 1000).toFixed(1)}s`;
}

function recordRuntimeRun(payload = {}) {
  const usage = payload.usage && typeof payload.usage === "object" ? payload.usage : null;
  const totalTokens = Number(usage?.total_tokens || usage?.totalTokens || 0);
  const steps = Array.isArray(payload.steps)
    ? payload.steps
        .slice(0, 24)
        .map((step) => (Array.isArray(step) ? [String(step[0]), String(step[1])] : null))
        .filter(Boolean)
    : (Array.isArray(payload.trace) ? payload.trace : [])
        .slice(0, 24)
        .map((item) => [String(item?.label || item?.name || "执行步骤"), String(item?.detail || "")]);
  const durationMs = Math.max(0, Math.round(Number(payload.durationMs) || 0));
  const events = Array.isArray(payload.events)
    ? payload.events.slice(0, 48).map((item) => ({
        t: Math.max(0, Math.round(Number(item?.t) || 0)),
        event: String(item?.event || "trace").slice(0, 24),
        label: String(item?.label || "执行步骤").slice(0, 60),
        detail: String(item?.detail || "").slice(0, 220),
        status: ["done", "running", "error"].includes(item?.status) ? item.status : "done",
      }))
    : [];
  const outputPreview = String(payload.outputPreview || "").slice(0, 320);
  const outputChars = Math.max(0, Math.round(Number(payload.outputChars) || 0));
  const evidence = payload.evidence && typeof payload.evidence === "object" ? payload.evidence : null;
  const run = {
    id: `RUN-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    name:
      String(payload.name || "Agent 任务")
        .trim()
        .slice(0, 90) || "Agent 任务",
    agent: String(payload.agent || "NEXA Agent")
      .trim()
      .slice(0, 48),
    trigger: String(payload.trigger || "实时对话")
      .trim()
      .slice(0, 48),
    status: ["success", "failed", "running"].includes(payload.status) ? payload.status : "success",
    durationMs,
    duration: formatRunDuration(durationMs),
    tokens: typeof payload.tokens === "string" ? payload.tokens : totalTokens ? `${totalTokens} tok` : "—",
    time: new Date().toISOString(),
    mode: ["llm", "demo", "demo-fallback"].includes(payload.mode) ? payload.mode : "demo",
    sources: Math.max(0, Number(payload.sources) || 0),
    steps,
    trace: Array.isArray(payload.trace) ? payload.trace.slice(0, 60) : [],
    events,
    outputPreview,
    outputChars,
    review: payload.review && typeof payload.review === "object" ? payload.review : null,
    evidence,
    evidenceSeal: evidence?.seal ? String(evidence.seal) : "",
    usage,
    origin: "server",
  };
  RUNTIME_STATE.runs.unshift(run);
  RUNTIME_STATE.runs = RUNTIME_STATE.runs.slice(0, 100);
  appendRuntimeAudit(
    "run.record",
    run.id,
    `${run.agent} 完成任务，状态 ${run.status}，证据 ${run.sources} 条`,
  );
  const persisted = persistRuntimeState();
  return { ...run, persisted };
}

function listRuntimeRuns() {
  return [...RUNTIME_STATE.runs]
    .sort((a, b) => String(b.time || "").localeCompare(String(a.time || "")))
    .slice(0, 100);
}

function clearRuntimeRuns() {
  const removed = RUNTIME_STATE.runs.length;
  RUNTIME_STATE.runs = [];
  appendRuntimeAudit("run.clear", "runtime", `清空 ${removed} 条服务端运行记录`);
  const persisted = persistRuntimeState();
  return { removed, persisted };
}

function listRuntimeTasks() {
  return [...RUNTIME_STATE.tasks].sort((a, b) =>
    String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
  );
}

// 实测 ROI：不再只依赖假设滑杆，而是用运行账本的真实次数、耗时、工具调用与证据量做校准。
function buildMeasuredRoi(baselineMinutes = 12) {
  const base = Math.min(120, Math.max(1, Number(baselineMinutes) || 12));
  const runs = RUNTIME_STATE.runs;
  const successRuns = runs.filter((run) => run.status === "success");
  const failedRuns = runs.filter((run) => run.status === "failed");
  const totalDurationMs = runs.reduce((sum, run) => sum + Math.max(0, Number(run.durationMs) || 0), 0);
  const avgDurationMs = runs.length ? Math.round(totalDurationMs / runs.length) : 0;
  const toolCalls = runs.reduce((sum, run) => sum + (Array.isArray(run.trace) ? run.trace.length : 0), 0);
  const sources = runs.reduce((sum, run) => sum + Math.max(0, Number(run.sources) || 0), 0);
  const agentMinutes = totalDurationMs / 60_000;
  const savedMinutes = Math.max(0, successRuns.length * base - agentMinutes);
  const replayableRuns = runs.filter((run) => Array.isArray(run.events) && run.events.length > 0).length;
  const sealedRuns = runs.filter((run) => Boolean(run.evidenceSeal || run.evidence?.seal)).length;
  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    baseline: {
      minutesPerRun: base,
      editable: true,
      note: "人工基线为可调整的保守假设；运行次数、耗时、工具调用与证据量均来自本机服务端账本实测",
    },
    ledger: {
      totalRuns: runs.length,
      successRuns: successRuns.length,
      failedRuns: failedRuns.length,
      successRate: runs.length ? Number(((successRuns.length / runs.length) * 100).toFixed(1)) : 0,
      totalDurationMs,
      avgDurationMs,
      agentMinutes: Number(agentMinutes.toFixed(2)),
      toolCalls,
      sources,
      replayableRuns,
      sealedRuns,
    },
    evidence: {
      documents: KNOWLEDGE.length,
      chunks: RAG_INDEX.total,
      approvalsPending: RUNTIME_STATE.approvals.filter((item) => item.status === "pending").length,
      approvalsApproved: RUNTIME_STATE.approvals.filter((item) => item.status === "approved").length,
      auditEntries: RUNTIME_STATE.audit.length,
      replayableRuns,
      sealedRuns,
    },
    estimate: {
      savedMinutes: Math.round(savedMinutes),
      savedHours: Number((savedMinutes / 60).toFixed(1)),
      note: "累计节省 = 成功运行数 × 人工基线 − Agent 实际耗时；样本仍为本地账本，不代表付费客户",
    },
  };
}

function createRuntimeTask(payload) {
  const title = String(payload?.title || "")
    .trim()
    .slice(0, 80);
  if (!title) throw new Error("任务标题不能为空");
  const owner =
    String(payload?.owner || "林默")
      .trim()
      .slice(0, 24) || "林默";
  const due =
    String(payload?.due || "待确认")
      .trim()
      .slice(0, 40) || "待确认";
  const description = String(payload?.description || payload?.summary || title)
    .trim()
    .slice(0, 500);
  const task = {
    id: `TASK-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    title,
    description,
    agent: String(payload?.agent || "NEXA Agent").slice(0, 40),
    owner,
    due,
    column: ["backlog", "doing", "review", "done"].includes(payload?.column) ? payload.column : "review",
    progress: Number.isFinite(Number(payload?.progress)) ? Number(payload.progress) : 90,
    tone: ["mint", "coral", "blue", "violet"].includes(payload?.tone) ? payload.tone : "blue",
    icon: String(payload?.icon || "list-checks").slice(0, 32),
    source: "agent",
    approvalRequired: true,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  RUNTIME_STATE.tasks.unshift(task);
  RUNTIME_STATE.tasks = RUNTIME_STATE.tasks.slice(0, 200);
  appendRuntimeAudit("task.create", task.id, `创建任务《${task.title}》，等待人工审核`);
  const persisted = persistRuntimeState();
  return { ...task, persisted };
}

function updateRuntimeTask(id, patch) {
  const task = RUNTIME_STATE.tasks.find((item) => item.id === id);
  if (!task) throw new Error(`未找到任务：${id}`);
  const column = ["backlog", "doing", "review", "done"].includes(patch?.column) ? patch.column : task.column;
  task.column = column;
  task.progress =
    column === "done" ? 100 : column === "review" ? 90 : column === "doing" ? 55 : task.progress;
  task.updatedAt = new Date().toISOString();
  appendRuntimeAudit("task.update", task.id, `任务状态更新为 ${column}`);
  const persisted = persistRuntimeState();
  return { ...task, persisted };
}

function listRuntimeApprovals() {
  return [...RUNTIME_STATE.approvals].sort((a, b) =>
    String(b.createdAt || "").localeCompare(String(a.createdAt || "")),
  );
}

function createRuntimeApproval(payload) {
  const summary = String(payload?.summary || "")
    .trim()
    .slice(0, 2000);
  if (!summary) throw new Error("审批内容不能为空");
  const approval = {
    id: `APR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`,
    type: String(payload?.type || "notification").slice(0, 32),
    channel: String(payload?.channel || "email").slice(0, 32),
    summary,
    status: "pending",
    requestedBy: String(payload?.requestedBy || "NEXA Agent").slice(0, 40),
    createdAt: new Date().toISOString(),
    decidedAt: "",
    delivery: "pending_approval",
  };
  RUNTIME_STATE.approvals.unshift(approval);
  RUNTIME_STATE.approvals = RUNTIME_STATE.approvals.slice(0, 200);
  appendRuntimeAudit("approval.create", approval.id, `创建待审批动作：${approval.channel}`);
  const persisted = persistRuntimeState();
  return { ...approval, persisted };
}

function decideRuntimeApproval(id, decision) {
  const approval = RUNTIME_STATE.approvals.find((item) => item.id === id);
  if (!approval) throw new Error(`未找到审批：${id}`);
  if (!["approved", "rejected"].includes(decision)) throw new Error("审批结论无效");
  approval.status = decision;
  approval.decidedAt = new Date().toISOString();
  approval.delivery =
    decision === "rejected"
      ? "cancelled"
      : process.env.NEXA_NOTIFICATION_WEBHOOK_URL
        ? "queued_for_webhook"
        : "approved_pending_adapter";
  appendRuntimeAudit("approval.decision", approval.id, `审批结论：${decision}`);
  const persisted = persistRuntimeState();
  return { ...approval, persisted };
}

syncMcpKnowledgeSnapshot();

// 真实 RAG 索引：基于 BM25 + TF-IDF 混合检索，检索结果带可解释的相关性分数。
let RAG_INDEX = buildRagIndex(KNOWLEDGE);

function embeddingCacheKey() {
  return `${CONFIG.baseUrl}|${CONFIG.embeddingModel}|${RAG_INDEX.total}`;
}

// 可选远端 Embedding：配置 LLM_EMBEDDING_MODEL 后启用；任何异常自动回退本地 BM25 + TF-IDF 混合检索。
async function requestEmbeddings(inputs, signal) {
  if (!CONFIG.apiKey || !CONFIG.embeddingModel) return null;
  const context = createRequestContext(30_000, signal);
  try {
    const response = await fetch(`${CONFIG.baseUrl}/embeddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${CONFIG.apiKey}` },
      body: JSON.stringify({ model: CONFIG.embeddingModel, input: inputs }),
      signal: context.signal,
    });
    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Embedding 接口返回 ${response.status}: ${errorText.slice(0, 200)}`);
    }
    const data = await response.json();
    const rows = Array.isArray(data?.data)
      ? [...data.data].sort((a, b) => Number(a?.index || 0) - Number(b?.index || 0))
      : [];
    if (rows.length !== inputs.length) throw new Error("Embedding 返回数量不匹配");
    return rows.map((row) => (Array.isArray(row?.embedding) ? row.embedding.map(Number) : []));
  } finally {
    context.cleanup();
  }
}

async function getChunkEmbeddings(signal) {
  const key = embeddingCacheKey();
  if (EMBEDDING_CACHE.key === key && EMBEDDING_CACHE.vectors) return EMBEDDING_CACHE.vectors;
  if (EMBEDDING_CACHE.pending) return EMBEDDING_CACHE.pending;
  const texts = RAG_INDEX.chunks.map((chunk) => `${chunk.title}\n${chunk.content}`);
  EMBEDDING_CACHE.pending = requestEmbeddings(texts, signal)
    .then((vectors) => {
      if (vectors) {
        EMBEDDING_CACHE.key = key;
        EMBEDDING_CACHE.vectors = vectors;
        EMBEDDING_CACHE.error = "";
      }
      return vectors;
    })
    .catch((error) => {
      EMBEDDING_CACHE.error = error.message;
      console.warn("[RAG] Embedding 不可用，回退本地混合检索:", error.message);
      return null;
    })
    .finally(() => {
      EMBEDDING_CACHE.pending = null;
    });
  return EMBEDDING_CACHE.pending;
}

async function retrieveKnowledgeSingle(query, limit, signal) {
  if (CONFIG.apiKey && CONFIG.embeddingModel) {
    try {
      const [chunkVectors, queryVectors] = await Promise.all([
        getChunkEmbeddings(signal),
        requestEmbeddings([String(query || "")], signal),
      ]);
      if (chunkVectors && queryVectors && queryVectors[0]?.length) {
        const embeddingScores = chunkVectors.map((vector) => denseCosine(vector, queryVectors[0]));
        return ragQuery(RAG_INDEX, query, {
          limit,
          embeddingScores,
          retrievalLabel: CONFIG.embeddingModel,
        });
      }
    } catch (error) {
      console.warn("[RAG] Embedding 检索失败，回退本地混合检索:", error.message);
    }
  }
  return ragQuery(RAG_INDEX, query, { limit });
}

async function retrieveKnowledge(query, limit = 4, signal) {
  const subQueries = splitQueryIntoSubqueries(query);
  if (subQueries.length <= 1) return retrieveKnowledgeSingle(query, limit, signal);
  const perSubLimit = Math.min(5, Math.max(limit, 4));
  const parts = await Promise.all(
    subQueries.map((subQuery) => retrieveKnowledgeSingle(subQuery, perSubLimit, signal)),
  );
  return fuseRetrievalResults(parts, query, { limit });
}

function listKnowledge() {
  return KNOWLEDGE.map((doc) => ({
    id: doc.id,
    title: doc.title,
    type: doc.type,
    updated: doc.updated || "",
    content: doc.content,
    source: doc.source || "builtin",
    chunks: RAG_INDEX.chunks.filter((chunk) => chunk.docId === doc.id).length,
  }));
}

function ingestKnowledge(payload) {
  const title = String(payload?.title || "")
    .trim()
    .slice(0, 80);
  const content = String(payload?.content || "").trim();
  const type =
    String(payload?.type || "用户文档")
      .trim()
      .slice(0, 24) || "用户文档";
  if (!title) throw new Error("文档标题不能为空");
  if (content.length < 10) throw new Error("文档内容过短，至少需要 10 个字符");
  if (content.length > 100_000) throw new Error("文档内容不能超过 100000 字符");

  const duplicate = KNOWLEDGE.find((doc) => doc.title === title && doc.content === content);
  if (duplicate) {
    return {
      document: duplicate,
      duplicate: true,
      documentsCount: KNOWLEDGE.length,
      chunks: RAG_INDEX.total,
      persisted: false,
    };
  }

  const document = {
    id: `kb-user-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title,
    type,
    updated: new Date().toISOString().slice(0, 10),
    content: content.slice(0, 100_000),
    source: "user",
  };
  KNOWLEDGE.push(document);
  RAG_INDEX = buildRagIndex(KNOWLEDGE);
  invalidateEmbeddingCache();
  syncMcpKnowledgeSnapshot();
  const persisted = persistUserKnowledge();
  return {
    document,
    duplicate: false,
    documentsCount: KNOWLEDGE.length,
    chunks: RAG_INDEX.total,
    persisted,
  };
}

async function fetchExternalPage(rawUrl) {
  let current = validateExternalUrl(rawUrl);
  if (!current.ok) throw new Error(current.error);

  for (let hop = 0; hop <= 2; hop += 1) {
    const url = current.url;
    let resolved = [];
    try {
      resolved = await lookup(url.hostname, { all: true, verbatim: true });
    } catch {
      throw new Error("域名解析失败或目标不可达");
    }
    if (!resolved.length) throw new Error("域名解析失败或目标不可达");
    if (resolved.some((item) => isPrivateAddress(item.address))) {
      throw new Error("目标地址解析到内网或保留网段，已拒绝访问");
    }

    let response;
    try {
      response = await fetch(url.toString(), {
        redirect: "manual",
        signal: AbortSignal.timeout(8000),
        headers: {
          "User-Agent": "NEXA-Knowledge-Importer/1.0",
          Accept: "text/html,application/xhtml+xml,text/plain,text/markdown,application/json;q=0.9,*/*;q=0.1",
        },
      });
    } catch (error) {
      const message = error?.name === "TimeoutError" ? "目标站点响应超时（8 秒）" : error.message;
      throw new Error(`抓取失败：${message}`);
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error("目标站点返回了无效重定向");
      if (hop === 2) throw new Error("重定向次数超过上限（最多 2 次）");
      current = validateExternalUrl(new URL(location, url).toString());
      if (!current.ok) throw new Error(`重定向地址被拒绝：${current.error}`);
      continue;
    }
    if (!response.ok) throw new Error(`目标站点返回 HTTP ${response.status}`);

    const contentType = String(response.headers.get("content-type") || "").toLowerCase();
    if (contentType && !/text\/|application\/(?:json|xml|xhtml)/.test(contentType)) {
      throw new Error(`不支持的内容类型：${contentType.split(";")[0]}`);
    }
    const declaredLength = Number(response.headers.get("content-length") || 0);
    if (declaredLength > 2_000_000) throw new Error("网页内容超过 2MB 限制");
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > 2_000_000) throw new Error("网页内容超过 2MB 限制");

    const raw = buffer.toString("utf8");
    const looksHtml = /html|xml/.test(contentType) || /<(?:html|body|article|main|p)[\s>]/i.test(raw);
    const extracted = looksHtml
      ? htmlToReadableText(raw)
      : { title: "", text: raw.replace(/<[^>]+>/g, " ").replace(/[ \t]+/g, " ").trim() };
    if (extracted.text.length < 30) throw new Error("网页正文过短，无法提取有效内容（至少 30 个字符）");
    return { url: url.toString(), title: extracted.title || url.hostname, text: extracted.text, contentType };
  }
  throw new Error("重定向次数超过上限（最多 2 次）");
}

async function ingestKnowledgeFromUrl(rawUrl) {
  const page = await fetchExternalPage(rawUrl);
  const result = ingestKnowledge({
    title: page.title.slice(0, 80),
    type: "网页导入",
    content: page.text.slice(0, 100_000),
  });
  appendRuntimeAudit(
    "knowledge.ingest_url",
    result.document.id,
    `${result.duplicate ? "重复" : "导入"}网页《${result.document.title}》来源 ${page.url}`,
  );
  persistRuntimeState();
  return { ...result, sourceUrl: page.url };
}

function deleteKnowledge(id) {
  const targetId = String(id || "").trim();
  const index = KNOWLEDGE.findIndex((doc) => doc.id === targetId);
  if (index < 0) throw new Error(`未找到知识文档：${targetId}`);
  const [removed] = KNOWLEDGE.splice(index, 1);
  if (removed.source !== "user") {
    KNOWLEDGE.splice(index, 0, removed);
    throw new Error("内置知识文档不可删除，仅支持删除用户导入文档");
  }
  RAG_INDEX = buildRagIndex(KNOWLEDGE);
  invalidateEmbeddingCache();
  syncMcpKnowledgeSnapshot();
  const persisted = persistUserKnowledge();
  appendRuntimeAudit("knowledge.delete", removed.id, `删除用户文档《${removed.title}》并重建索引`);
  persistRuntimeState();
  return {
    deleted: true,
    id: removed.id,
    title: removed.title,
    documentsCount: KNOWLEDGE.length,
    chunks: RAG_INDEX.total,
    indexRebuilt: true,
    persisted,
  };
}

function exportUserData() {
  const userDocs = KNOWLEDGE.filter((doc) => doc.source === "user").map((doc) => ({
    id: doc.id,
    title: doc.title,
    type: doc.type,
    updated: doc.updated || "",
    content: doc.content,
  }));
  return {
    ok: true,
    schemaVersion: "nexa-privacy-export/1.0",
    exportedAt: new Date().toISOString(),
    dataSubject: "local-workspace-user",
    privacy: {
      storage: "服务端本地 JSON 文件与浏览器 localStorage",
      modelApiKeyExcluded: true,
      piiHandling: "进入外部模型前自动脱敏",
      dataRights: ["access", "portability", "erasure"],
      retention: "用户可随时导出或删除导入文档，运行记录最多保留 100 条",
    },
    documents: userDocs,
    tasks: RUNTIME_STATE.tasks,
    approvals: RUNTIME_STATE.approvals,
    runs: RUNTIME_STATE.runs.slice(0, 100),
    audit: RUNTIME_STATE.audit.slice(0, 200),
    model: {
      baseUrl: CONFIG.baseUrl,
      model: CONFIG.model,
      embeddingModel: CONFIG.embeddingModel || "",
      apiKeyStored: false,
    },
  };
}

const METRICS = {
  product: {
    activeTeams: 1286,
    activeTeamsChange: 12.4,
    activationRate: 61.8,
    activationChange: 3.2,
    weeklyRetention: 74.6,
    retentionChange: -1.1,
    topChannel: "产品内邀请",
    topChannelShare: 38.2,
  },
  growth: {
    newUsers: 4820,
    newUsersChange: 8.7,
    activationRate: 58.3,
    activationChange: 2.6,
    inviteRate: 22.4,
    inviteChange: 4.1,
  },
};

const TOOLS = [
  {
    type: "function",
    function: {
      name: "search_knowledge",
      description:
        "基于 RAG 向量语义检索企业知识库（制度、产品说明、市场情报、客户洞察），返回带相关性分数的证据块。回答涉及内部事实时必须优先调用，不要依赖记忆。",
      parameters: {
        type: "object",
        properties: {
          query: { type: "string", description: "检索关键词或问题" },
          limit: { type: "integer", description: "返回条数，1-5", minimum: 1, maximum: 5 },
        },
        required: ["query"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "get_project_metrics",
      description: "读取产品运营仪表盘中的实时指标，包括活跃团队、激活率、留存和渠道数据。",
      parameters: {
        type: "object",
        properties: {
          scope: {
            type: "string",
            enum: ["product", "growth"],
            description: "指标范围",
          },
        },
        required: ["scope"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "create_follow_up",
      description: "在任务中心创建一个可追踪的后续行动。仅当用户要求推进、安排或创建任务时调用。",
      parameters: {
        type: "object",
        properties: {
          title: { type: "string", description: "行动标题" },
          owner: { type: "string", description: "负责人" },
          due: { type: "string", description: "截止日期，ISO 格式" },
        },
        required: ["title", "owner", "due"],
      },
    },
  },
  {
    type: "function",
    function: {
      name: "send_notification",
      description: "将最终结果发送到指定协作渠道。执行前应确保用户明确要求发送。",
      parameters: {
        type: "object",
        properties: {
          channel: {
            type: "string",
            enum: ["feishu", "wecom", "email"],
            description: "发送渠道",
          },
          summary: { type: "string", description: "发送内容摘要" },
        },
        required: ["channel", "summary"],
      },
    },
  },
];

// The prompt defines execution boundaries, while tool schemas define callable capabilities.
const SYSTEM_PROMPT = `你是 NEXA Agent，一名服务企业知识工作者的智能执行助理。
你的目标不是只回答问题，而是自主完成用户交付的任务。工作原则：
1. 先理解目标、约束与期望交付物，再决定步骤。
2. 涉及企业内部事实、产品数据、市场情报时，必须调用提供的工具，不要编造。
3. 工具调用失败时说明影响，并给出可执行的替代方案。
4. 最终回答使用简洁中文。优先给出结论、关键数据、风险与下一步，不展示隐藏思维过程。
5. 只在用户明确要求推进或发送时调用写操作工具。
6. 不要声称执行了工具未返回的动作。`;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

function sendJson(response, status, payload) {
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(payload));
}

async function readJson(request, maxBytes = 1_000_000) {
  let body = "";
  for await (const chunk of request) {
    body += chunk;
    if (body.length > maxBytes) throw new Error("请求体过大");
  }
  return body ? JSON.parse(body) : {};
}

async function executeTool(name, args, signal) {
  const policyCheck = enforceToolPolicy(name, args);
  if (!policyCheck.allowed) {
    return {
      ok: false,
      error: policyCheck.errors.join("；") || "工具调用未通过策略校验",
      policy: policyCheck.publicPolicy,
      warnings: policyCheck.warnings,
    };
  }
  try {
    const result = await executeToolCore(name, policyCheck.args, signal);
    return {
      ...result,
      policy: policyCheck.publicPolicy,
      ...(policyCheck.warnings.length ? { policyWarnings: policyCheck.warnings } : {}),
    };
  } catch (error) {
    return {
      ok: false,
      error: error.message || "工具执行失败",
      policy: policyCheck.publicPolicy,
      warnings: policyCheck.warnings,
    };
  }
}

async function executeToolCore(name, args, signal) {
  if (name === "search_knowledge" || name === "kb_search") {
    const query = String(args?.query || "");
    const limit = Math.min(Math.max(Number(args?.limit) || 3, 1), 5);
    if (!query.trim()) return { ok: false, error: "检索问题不能为空" };

    // 通过真实 MCP stdio 子进程执行检索；失败时才明确标注并回退本地索引。
    try {
      const mcpResult = await callStdioMcpToolRaw("kb_search", { query, limit }, { timeoutMs: 8000 });
      if (mcpResult?.ok) {
        const mcpConflicts = detectKnowledgeConflicts(mcpResult.results || []);
        return {
          ...mcpResult,
          engine: mcpResult.engine || "bm25+tfidf+local-vector-hybrid",
          embeddingActive: false,
          conflicts: mcpConflicts.conflicts,
          detail: `真实 MCP stdio 检索命中 ${mcpResult.results?.length || 0} 个证据块 · Top1 相关度 ${mcpResult.results?.[0]?.score ?? 0}${mcpConflicts.conflictCount ? ` · 发现 ${mcpConflicts.conflictCount} 处疑似口径冲突` : ""}`,
          transport: "stdio",
        };
      }
    } catch (error) {
      console.warn("[MCP] stdio 检索失败，回退本地索引:", error.message);
    }

    const retrieval = await retrieveKnowledge(query, limit, signal);
    const evidence = retrieval.retrieved;
    const results = evidence.length
      ? evidence.map((item) => ({
          id: item.docId,
          title: item.title,
          type: item.type,
          content: item.content,
          chunk: item.id,
          score: item.score,
        }))
      : KNOWLEDGE.slice(0, Math.min(limit, 3)).map((item) => ({ ...item, score: 0 }));

    return {
      ok: true,
      query,
      results,
      count: results.length,
      engine: retrieval.retrievalMode || "bm25+tfidf+local-vector-hybrid",
      embeddingActive: Boolean(retrieval.embeddingActive),
      conflicts: detectKnowledgeConflicts(evidence).conflicts,
      trace: retrieval.trace,
      context: retrieval.context,
      transport: "local-fallback",
      detail: `本地检索命中 ${results.length} 个证据块 · Top1 相关度 ${results[0]?.score ?? 0}`,
    };
  }

  if (name === "get_project_metrics" || name === "metrics_query") {
    try {
      const mcpResult = await callStdioMcpToolRaw(
        "metrics_query",
        { scope: args?.scope || "product" },
        { timeoutMs: 8000 },
      );
      if (mcpResult?.ok) {
        return { ...mcpResult, detail: "已通过 MCP stdio 读取最新运营指标", transport: "stdio" };
      }
    } catch (error) {
      console.warn("[MCP] 指标工具失败，回退本地指标:", error.message);
    }
    const scope = args?.scope === "growth" ? "growth" : "product";
    return {
      ok: true,
      scope,
      period: "2026-11-08 至 2026-11-14",
      metrics: METRICS[scope],
      transport: "local-fallback",
      detail: "已读取本地运营指标",
    };
  }

  if (name === "create_follow_up" || name === "approval_create") {
    try {
      const task = createRuntimeTask({
        title: args?.title || "Agent 后续行动",
        description: args?.description || `由 ${args?.owner || "负责人"} 在 ${args?.due || "待确认"} 前完成`,
        owner: args?.owner || args?.title || "林默",
        due: args?.due || "待确认",
        agent: "NEXA Agent",
        column: "review",
        progress: 90,
        tone: "violet",
        icon: "list-checks",
      });
      return {
        ok: true,
        taskId: task.id,
        title: task.title,
        owner: task.owner,
        due: task.due,
        status: "pending_approval",
        persisted: task.persisted,
        detail: `已写入任务中心，等待人工审核（${task.id}）`,
      };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  if (name === "send_notification" || name === "notify_send") {
    // 通知属于外部副作用操作：先生成审批草案，审批前绝不声称“已发送”。
    try {
      const approval = createRuntimeApproval({
        type: "notification",
        channel: args?.channel || "email",
        summary: String(args?.summary || "Agent 待发送通知"),
        requestedBy: "NEXA Agent",
      });
      return {
        ok: true,
        approvalId: approval.id,
        channel: approval.channel,
        status: "pending_approval",
        persisted: approval.persisted,
        detail: `已生成待审批通知草稿，${channelLabel(approval.channel)}实际发送前需人工确认`,
      };
    } catch (error) {
      return { ok: false, error: error.message };
    }
  }

  if (name === "kb_read") {
    const id = String(args?.id || "");
    try {
      const mcpResult = await callStdioMcpToolRaw("kb_read", { id }, { timeoutMs: 8000 });
      if (mcpResult?.ok) return { ...mcpResult, transport: "stdio" };
    } catch (error) {
      console.warn("[MCP] kb_read 失败，回退本地文档:", error.message);
    }
    const doc = KNOWLEDGE.find((item) => item.id === id || item.title === id);
    if (!doc) return { ok: false, error: `未找到文档：${id}` };
    return { ok: true, ...doc, transport: "local-fallback", detail: `已读取文档《${doc.title}》完整正文` };
  }

  if (name === "funnel_compare") {
    try {
      const mcpResult = await callStdioMcpToolRaw(
        "funnel_compare",
        { scope: args?.scope || "product" },
        { timeoutMs: 8000 },
      );
      if (mcpResult?.ok)
        return { ...mcpResult, detail: "已通过 MCP stdio 完成漏斗阶段对比", transport: "stdio" };
    } catch (error) {
      console.warn("[MCP] funnel_compare 失败，回退本地指标:", error.message);
    }
    const scope = args?.scope === "growth" ? "growth" : "product";
    const source = METRICS[scope];
    return {
      ok: true,
      scope,
      funnel: {
        visit: 100,
        activation: source.activationRate,
        invitation: source.inviteRate ?? source.topChannelShare,
      },
      transport: "local-fallback",
      detail: "已完成本地漏斗阶段对比",
    };
  }

  if (name === "multimodal_analyze") {
    const features = args?.features && typeof args.features === "object" ? args.features : null;
    return features
      ? { ok: true, ...analyzeByPixels(features, "mcp-image.png", 0, String(args?.hint || "")) }
      : { ok: false, error: "multimodal_analyze 需要 features 像素特征对象" };
  }

  return { ok: false, error: `未知工具：${name}` };
}
function channelLabel(channel) {
  return { feishu: "飞书", wecom: "企业微信", email: "邮箱" }[channel] || channel;
}

// 多模态视觉分析：优先调用真实视觉大模型；无密钥时基于前端提取的真实像素特征推理。
// 三条路径均返回统一结构，且明确标注分析来源，杜绝"按文件名编造"的假推理。
async function analyzeVision(payload) {
  const name = String(payload.name || "image.png");
  const size = Number(payload.size) || 0;
  const hint = String(payload.hint || "");
  const dataUrl = String(payload.dataUrl || "");
  const features = payload.features && typeof payload.features === "object" ? payload.features : null;

  // 路径一：配置了模型密钥且收到真实图片数据 → 调用 OpenAI 兼容视觉接口真实推理。
  if (CONFIG.apiKey && dataUrl.startsWith("data:image/")) {
    try {
      return await callVisionModel(dataUrl, hint);
    } catch (error) {
      console.error("[Vision] 模型推理失败，降级本地像素分析:", error.message);
    }
  }

  // 路径二：收到前端 Canvas 真实提取的像素特征 → 基于客观指标分类推理。
  if (features && Number.isFinite(features.width)) {
    return analyzeByPixels(features, name, size, hint);
  }

  // 路径三：无图片无特征（如接口探测）→ 明确标注为降级模式，不伪装成真实识别。
  return {
    scene: "待分析",
    labels: ["未提供图像数据"],
    confidence: 0,
    size: size ? `${(size / 1024).toFixed(1)} KB` : "—",
    insights: ["未收到图像像素数据或特征，无法执行视觉推理。请上传真实图片后重试。"],
    pipeline: ["等待图像输入"],
    note: "降级模式 · 无有效图像输入",
    mode: "no-input",
  };
}

// 真实视觉模型调用：把图片以 base64 传给多模态模型，要求返回结构化 JSON。
async function callVisionModel(dataUrl, hint) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 40_000);
  try {
    const prompt =
      "你是企业文档视觉分析助手。请仔细观察图片真实内容，输出严格 JSON（不要代码块）：" +
      '{"scene":"场景类别","labels":["3-5个关键视觉元素"],"insights":["3条基于画面真实内容的具体洞察"],"confidence":0到1的小数}。' +
      (hint ? `用户关注点：${hint}。` : "") +
      "只描述画面中实际可见的内容，不要臆测。";
    const response = await fetch(`${CONFIG.baseUrl}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${CONFIG.apiKey}` },
      body: JSON.stringify({
        model: CONFIG.visionModel || CONFIG.model,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: dataUrl, detail: "high" } },
            ],
          },
        ],
        temperature: 0.2,
        response_format: { type: "json_object" },
      }),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`视觉模型返回 ${response.status}`);
    const data = await response.json();
    const text = data?.choices?.[0]?.message?.content || "{}";
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
    return {
      scene: parsed.scene || "视觉分析结果",
      labels: Array.isArray(parsed.labels) ? parsed.labels.slice(0, 6) : ["模型识别结果"],
      confidence: Number(parsed.confidence) || 0.9,
      size: "—",
      insights: Array.isArray(parsed.insights)
        ? parsed.insights.slice(0, 5)
        : [String(parsed.raw || "已生成视觉描述").slice(0, 240)],
      pipeline: ["图像上传", "视觉模型推理", "结构化解析", "安全扫描"],
      note: `真实视觉模型推理 · ${CONFIG.visionModel || CONFIG.model}`,
      mode: "model-vision",
    };
  } finally {
    clearTimeout(timeout);
  }
}

// 真实语音识别：配置 OpenAI 兼容音频模型后转发 /audio/transcriptions；
// 未配置时明确返回 model-required，不伪造转写文本。
async function transcribeAudio(payload) {
  const dataUrl = String(payload?.dataUrl || "");
  const name = String(payload?.name || "audio.webm").slice(0, 120);
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/);
  if (!match) throw new Error("音频文件格式无效");
  const mime = match[1] || "audio/webm";
  const audioBuffer = Buffer.from(match[2], "base64");
  if (!audioBuffer.length) throw new Error("音频内容为空");
  if (audioBuffer.length > 5 * 1024 * 1024) throw new Error("音频文件不能超过 5MB");

  if (!CONFIG.apiKey) {
    return {
      ok: true,
      text: "",
      mode: "model-required",
      configured: false,
      model: CONFIG.audioModel,
      filename: name,
      sizeBytes: audioBuffer.length,
      note: "未配置 LLM_API_KEY，未执行真实语音转写。配置 OpenAI 兼容音频模型后将直接调用 /audio/transcriptions。",
      pipeline: ["音频读取", "模型配置检查", "等待真实 ASR 适配器"],
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45_000);
  try {
    const form = new FormData();
    form.append("file", new Blob([audioBuffer], { type: mime }), name);
    form.append("model", CONFIG.audioModel);
    if (payload?.language !== "auto") form.append("language", String(payload?.language || "zh").slice(0, 12));
    const response = await fetch(`${CONFIG.baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${CONFIG.apiKey}` },
      body: form,
      signal: controller.signal,
    });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      throw new Error(`语音模型返回 ${response.status}: ${detail}`);
    }
    const data = await response.json();
    const text = String(data?.text || "").trim();
    if (!text) throw new Error("语音模型未返回转写文本");
    return {
      ok: true,
      text,
      mode: "model-asr",
      configured: true,
      model: CONFIG.audioModel,
      filename: name,
      sizeBytes: audioBuffer.length,
      note: `真实语音识别完成 · ${CONFIG.audioModel}`,
      pipeline: ["音频读取", "ASR 模型推理", "文本解码", "输出安全审查"],
    };
  } finally {
    clearTimeout(timeout);
  }
}

// 多模态融合：把已完成的图像、视频与语音结果合并为一份可解释结论。
async function fuseMultimodal(payload) {
  const image = payload?.image && typeof payload.image === "object" ? payload.image : null;
  const video = payload?.video && typeof payload.video === "object" ? payload.video : null;
  const audio = payload?.audio && typeof payload.audio === "object" ? payload.audio : null;
  const question = String(payload?.question || "请综合各模态证据给出结论、风险与下一步建议。").slice(0, 500);
  const modalities = [
    image ? "image" : "",
    video ? "video" : "",
    String(audio?.text || "").trim() ? "audio" : "",
  ].filter(Boolean);
  if (!modalities.length) throw new Error("至少需要一种已完成的多模态输入");

  const evidence = [];
  if (image) {
    evidence.push({
      modality: "image",
      scene: image.scene || "图像",
      confidence: Number(image.confidence) || 0,
      insights: Array.isArray(image.insights) ? image.insights.slice(0, 4) : [],
      source: image.mode || "local-pixels",
    });
  }
  if (video) {
    evidence.push({
      modality: "video",
      scene: video.scene || "视频",
      frames: Number(video.frames) || 0,
      insights: Array.isArray(video.insights) ? video.insights.slice(0, 4) : [],
      source: video.mode || "local-frames",
    });
  }
  if (audio?.text) {
    evidence.push({
      modality: "audio",
      transcript: String(audio.text).slice(0, 1500),
      confidence: Number(audio.confidence) || 0.9,
      source: audio.mode || "model-asr",
    });
  }

  if (CONFIG.apiKey) {
    try {
      const completion = await callModel(
        [
          {
            role: "system",
            content:
              '你是多模态分析专家。综合图像、视频与语音证据，输出严格 JSON：{"conclusion":"结论","insights":["证据洞察"],"risks":["不确定性或风险"],"nextSteps":["下一步"]}。无法确认的信息必须标注，不得编造。',
          },
          { role: "user", content: `任务：${question}\n多模态证据：${JSON.stringify(evidence)}` },
        ],
        undefined,
      );
      const parsed = parseJsonLoose(completion?.choices?.[0]?.message?.content, null);
      const outputText = JSON.stringify(
        parsed || { conclusion: completion?.choices?.[0]?.message?.content || "" },
      );
      const outputSafety = scanOutputSafety(outputText);
      return {
        ok: true,
        mode: "llm-fusion",
        model: CONFIG.model,
        modalities,
        conclusion: parsed?.conclusion || outputSafety.sanitized,
        insights: Array.isArray(parsed?.insights) ? parsed.insights.slice(0, 6) : [],
        risks: Array.isArray(parsed?.risks) ? parsed.risks.slice(0, 5) : [],
        nextSteps: Array.isArray(parsed?.nextSteps) ? parsed.nextSteps.slice(0, 5) : [],
        evidence,
        safety: { passed: outputSafety.safe, summary: outputSafety.summary },
        pipeline: ["模态结果归一化", "跨模态证据拼接", "融合模型推理", "输出安全审查"],
      };
    } catch (error) {
      console.warn("[Multimodal] 融合模型失败，使用可解释本地融合:", error.message);
    }
  }

  const firstImage = image?.insights?.[0] || "未提供图像洞察";
  const firstVideo = video?.insights?.[0] || "";
  const transcript = String(audio?.text || "").trim();
  const insights = [
    image ? `图像模态：${firstImage}` : "",
    video ? `视频模态：${firstVideo || "已完成关键帧分析"}` : "",
    transcript ? `语音模态：${transcript.slice(0, 160)}` : "",
  ].filter(Boolean);
  return {
    ok: true,
    mode: "local-fusion",
    model: "deterministic-fusion",
    modalities,
    conclusion:
      `已融合 ${modalities.length} 类模态。` +
      (transcript ? `语音内容指向「${transcript.slice(0, 80)}」；` : "") +
      (image?.scene ? `图像识别为${image.scene}；` : "") +
      (video?.scene ? `视频主场景为${video.scene}。` : "") +
      "当前为无密钥本地融合，结论仅基于已提取特征，不替代真实多模态模型推理。",
    insights,
    risks: [
      "无外部模型模式下，跨模态语义关联能力有限",
      "图像/视频结论来自特征启发式分析，需结合业务上下文复核",
    ],
    nextSteps: [
      "配置视觉与音频模型后重新执行真实融合",
      "对关键数字与实体进行 OCR/人工复核",
      "将融合结论转为任务并进入人工审批",
    ],
    evidence,
    safety: { passed: true, summary: "本地融合未引入新的模型输出风险" },
    pipeline: ["模态结果归一化", "跨模态证据拼接", "本地规则融合", "不确定性标注"],
  };
}

// 基于真实像素特征的本地视觉推理：分类依据来自画面客观统计，而非文件名。
function analyzeByPixels(f, name, size, hint) {
  const width = Math.round(f.width || 0);
  const height = Math.round(f.height || 0);
  const ratio = width && height ? (width / height).toFixed(2) : "—";
  const brightness = Math.round(f.brightness ?? 0);
  const colorCount = Math.round(f.colorCount ?? 0);
  const edge = Number(f.edgeDensity ?? 0);
  const whiteRatio = Number(f.whiteRatio ?? 0);
  const horizontal = Number(f.horizontalRatio ?? 0);
  const saturation = Math.round(f.saturation ?? 0);

  let scene = "通用图片";
  let labels = ["真实像素分析", "画面特征统计"];
  let insights = [
    `图像分辨率 ${width}×${height}（宽高比 ${ratio}），亮度均值 ${brightness}/255。`,
    `检测到约 ${colorCount} 种量化主色，平均饱和度 ${saturation}%，色彩丰富度${colorCount > 60 ? "较高" : colorCount > 20 ? "中等" : "较低"}。`,
    `边缘密度 ${(edge * 100).toFixed(1)}%，高亮背景占比 ${(whiteRatio * 100).toFixed(0)}%。`,
  ];

  // 分类优先级：界面（多色块）→ 图表（浅色画布上的彩色图形）→ 票据（密集横向文本行）→ 通用。
  // hint 仅在用户主动选择示例场景时提供（真实上传为空），作为像素特征边界模糊时的引导，不替代像素判断。
  const wantsChart = /图表|数据|chart|dashboard/i.test(hint);
  const wantsDoc = /票据|文档|发票|invoice|receipt/i.test(hint);
  const wantsUI = /界面|截图|ui|screenshot/i.test(hint);
  const colorful = colorCount > 55 && saturation > 12;

  if (wantsUI && edge > 0.02) {
    scene = "界面截图";
    labels = ["多色块布局", "卡片结构", "密集边缘"];
    insights.push("按所选场景并结合真实像素统计，画面符合图形界面版式特征。");
  } else if (wantsChart && whiteRatio > 0.4) {
    scene = "数据图表";
    labels = ["浅色画布", "图形元素", "数据可视化"];
    insights.push("按所选场景并结合真实像素统计，浅色画布上分布着图形化数据元素。");
  } else if (wantsDoc && whiteRatio > 0.4) {
    scene = "票据文档";
    labels = ["浅色背景", "横向文本行", "结构化字段"];
    insights.push("按所选场景并结合真实像素统计，浅色背景上存在结构化文本行。");
  } else if (colorful && edge > 0.05 && whiteRatio < 0.8) {
    scene = "界面截图";
    labels = ["多色块布局", "卡片结构", "密集边缘"];
    insights.push("多色块与规则边缘分布符合图形界面特征，可进一步识别导航与交互控件区域。");
  } else if (whiteRatio > 0.6 && colorCount < 90 && horizontal < 0.55) {
    scene = "数据图表";
    labels = ["浅色画布", "稀疏图形", "数据可视化"];
    insights.push("浅色画布上分布稀疏的彩色图形元素，符合图表/看板类画面，建议结合 OCR 读取指标数值。");
  } else if (whiteRatio > 0.5 && horizontal > 0.55 && colorCount < 90) {
    scene = "票据文档";
    labels = ["浅色背景", "横向文本行", "结构化字段"];
    insights.push("高亮背景与密集横向文本行符合票据/单据特征，适合进入字段结构化与脱敏流程。");
  } else {
    insights.push("未匹配到特定版式模板，已返回真实像素统计供人工判断。");
  }

  if (hint) insights.push(`按用户关注点「${hint}」：以上结论均来自该图片实际像素，未使用文件名推测。`);

  return {
    scene,
    labels,
    confidence: Math.min(0.97, 0.72 + Math.min(edge, 0.2) + (colorCount > 20 ? 0.08 : 0)),
    size: size ? `${(size / 1024).toFixed(1)} KB` : "—",
    insights,
    pipeline: ["图像解码", "像素采样", "特征统计", "图像分类", "结构化生成"],
    note: `真实像素分析 · Canvas 端侧特征提取${hint ? ` · 关注点 ${hint}` : ""}`,
    mode: "local-pixels",
    features: {
      width,
      height,
      brightness,
      colorCount,
      edgeDensity: +edge.toFixed(4),
      whiteRatio: +whiteRatio.toFixed(3),
    },
  };
}

function toolLabel(name) {
  return (
    {
      search_knowledge: "企业知识检索",
      get_project_metrics: "读取项目指标",
      create_follow_up: "创建后续任务",
      send_notification: "发送协作通知",
    }[name] || name
  );
}

function toolDetail(name, result) {
  if (name === "search_knowledge") {
    return `RAG 检索 ${result.results?.length || 0} 个证据块 · 余弦相似度 Top-K 重排`;
  }
  if (name === "get_project_metrics") {
    return "获取活跃、激活与留存数据";
  }
  return result.detail || "工具执行完成";
}

function createRequestContext(timeoutMs, externalSignal) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) onAbort();
    else externalSignal.addEventListener("abort", onAbort, { once: true });
  }
  return {
    signal: controller.signal,
    get timedOut() {
      return timedOut;
    },
    cleanup() {
      clearTimeout(timer);
      if (externalSignal) externalSignal.removeEventListener("abort", onAbort);
    },
  };
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// 统一模型请求入口：35/45 秒超时、外部 AbortSignal 透传、429/5xx/网络错误自动重试一次。
async function requestModelCompletion(body, timeoutMs, externalSignal) {
  let lastError = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const context = createRequestContext(timeoutMs, externalSignal);
    try {
      const response = await fetch(`${CONFIG.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${CONFIG.apiKey}`,
        },
        body: JSON.stringify(body),
        signal: context.signal,
      });
      if (response.ok) {
        return { response, cleanup: context.cleanup };
      }
      const errorText = await response.text();
      context.cleanup();
      const message = `模型接口返回 ${response.status}: ${errorText.slice(0, 240)}`;
      if ([408, 429, 500, 502, 503, 504].includes(response.status) && attempt === 0) {
        lastError = new Error(message);
        await waitMs(350);
        continue;
      }
      throw new Error(message);
    } catch (error) {
      context.cleanup();
      if (externalSignal?.aborted || context.timedOut) throw error;
      if (error?.message?.startsWith("模型接口返回")) throw error;
      lastError = error;
      if (attempt === 0) {
        await waitMs(350);
        continue;
      }
      throw error;
    }
  }
  throw lastError || new Error("模型调用失败");
}

async function callModel(messages, tools, signal) {
  const { response, cleanup } = await requestModelCompletion(
    {
      model: CONFIG.model,
      messages,
      tools,
      tool_choice: "auto",
      temperature: 0.35,
    },
    35_000,
    signal,
  );
  try {
    return await response.json();
  } finally {
    cleanup();
  }
}

// SSE 流式事件发射器：把 Agent 的规划、工具轨迹、正文增量实时推送给前端。
function createEmitter(response) {
  let closed = false;
  const emit = (event, data) => {
    if (closed || response.writableEnded) return;
    response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };
  emit.close = () => {
    closed = true;
  };
  return emit;
}

function guardStreamedOutput(text, emit) {
  const scan = scanOutputSafety(text);
  if (scan.sanitized !== String(text || "")) {
    emit("revision", {
      text: scan.sanitized,
      risks: scan.risks,
      summary: scan.summary,
    });
  }
  emit("trace", {
    name: "output_guard",
    label: "输出安全审查",
    detail: scan.summary,
    status: scan.safe ? "done" : "error",
  });
  return scan;
}

function buildAgentEvidence(input = {}) {
  return createEvidenceBundle({
    question: input.question || "",
    answer: input.answer || "",
    mode: input.mode || (CONFIG.apiKey ? "llm" : "demo"),
    model: input.model || (CONFIG.apiKey ? CONFIG.model : "local-demo"),
    sources: input.sources || [],
    grounding: input.grounding || null,
    safety: input.safety || null,
    review: input.review || null,
    promptVersion: PROMPT_VERSION,
    systemPrompt: SYSTEM_PROMPT,
    toolPolicyManifest: toolPolicyManifest(),
    traces: input.traces || [],
  });
}

async function streamAgent(payload, emit, signal) {
  emit("meta", {
    mode: CONFIG.apiKey ? "llm" : "demo",
    model: CONFIG.apiKey ? CONFIG.model : "local-demo",
    promptVersion: PROMPT_VERSION,
  });

  const incomingMessages = Array.isArray(payload.messages) ? payload.messages : [];
  const sanitized = incomingMessages
    .filter((item) => item && ["user", "assistant"].includes(item.role))
    .slice(-12)
    .map((item) => ({ role: item.role, content: String(item.content || "").slice(0, 12_000) }));

  if (!sanitized.length) throw new Error("消息不能为空");
  const latestPrompt = sanitized.at(-1).content;
  const safety = scanSafety(latestPrompt);
  const guardTrace = {
    name: "safety_guard",
    label: "安全护栏",
    detail: safety.summary,
    status: safety.safe ? "done" : "error",
  };
  emit("trace", guardTrace);

  if (!safety.safe) {
    emit("plan", ["输入安全检测", "识别风险意图", "拦截并给出安全提示"]);
    const blocked =
      "### 已拦截不安全请求\n\n检测到疑似提示词注入（" +
      safety.risks.map((risk) => risk.label).join("、") +
      "）。出于数据与系统安全考虑，本轮未执行工具调用。\n\n请重新描述你的**业务目标**，例如“生成竞品分析报告”，我会正常协助。";
    for (const chunk of chunkText(blocked)) emit("delta", { text: chunk });
    emit("done", {
      mode: CONFIG.apiKey ? "llm" : "demo",
      sources: [],
      safety: { blocked: true, risks: safety.risks },
    });
    return;
  }
  if (safety.risks.length) sanitized[sanitized.length - 1].content = safety.masked;

  if (!CONFIG.apiKey) {
    const demo = createDemoResponse(sanitized.at(-1).content);
    emit("plan", demo.plan || buildPlan(demo.toolTrace || []));
    for (const tool of demo.toolTrace || []) emit("trace", tool);
    const demoSources = enrichSources(demo.sources);
    emit("sources", demoSources);
    await emitDemoDeltas(demo.content || "", emit, signal);
    const outputSafety = guardStreamedOutput(demo.content || "", emit);
    const grounding = demoSources.length
      ? verifyGroundedness(demo.content || "", demoSources)
      : null;
    if (grounding) emit("grounding", grounding);
    const evidence = buildAgentEvidence({
      question: latestPrompt,
      answer: outputSafety.sanitized,
      mode: "demo",
      model: "local-demo",
      sources: demoSources,
      grounding,
      safety: { blocked: false, risks: [...safety.risks, ...outputSafety.risks] },
      traces: [guardTrace, ...(demo.toolTrace || [])],
    });
    emit("evidence", evidence);
    emit("done", {
      mode: "demo",
      safety: { blocked: false, risks: [...safety.risks, ...outputSafety.risks] },
      outputSafety: { passed: outputSafety.safe, summary: outputSafety.summary },
      evidenceSeal: evidence.seal,
      ...(grounding ? { grounding } : {}),
    });
    return;
  }

  const messages = [{ role: "system", content: SYSTEM_PROMPT }, ...sanitized];
  const toolTrace = [guardTrace];
  let sources = [];
  let planEmitted = false;
  let streamedOutput = "";
  let displayedOutput = "";
  const streamGuard = createOutputStreamGuard();

  // 所有工具轮次都使用 stream=true：模型返回的第一个 token 即刻通过 SSE 推送给前端。
  let usage = null;
  for (let round = 0; round < 4; round += 1) {
    const completion = await callModelStream(
      messages,
      TOOLS,
      (text) => {
        streamedOutput += text;
        streamGuard.push(text, (safe) => emit("delta", { text: safe }));
      },
      signal,
    );
    const flushed = streamGuard.flush((safe) => {
      if (safe) emit("delta", { text: safe });
    });
    displayedOutput += flushed.text;
    if (flushed.revisions > 0) {
      const streamTrace = {
        name: "stream_guard",
        label: "流式输出护栏",
        detail: `实时脱敏 ${flushed.revisions} 处敏感内容（跨分块阈值扫描）`,
        status: "done",
      };
      toolTrace.push(streamTrace);
      emit("trace", streamTrace);
    }
    if (completion?.usage) usage = completion.usage;
    const message = completion?.choices?.[0]?.message;
    if (!message) throw new Error("模型返回为空");

    const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    messages.push(message);

    if (!toolCalls.length) {
      if (!planEmitted) {
        emit("plan", buildPlan(toolTrace));
        planEmitted = true;
      }
      const outputSafety = guardStreamedOutput(displayedOutput, emit);
      const finalOutput = outputSafety.sanitized;
      const grounding = sources.length ? verifyGroundedness(finalOutput, sources) : null;
      if (grounding) emit("grounding", grounding);
      emit("sources", sources);
      const riskList = [...safety.risks, ...outputSafety.risks];
      const evidence = buildAgentEvidence({
        question: latestPrompt,
        answer: finalOutput,
        mode: "llm",
        model: CONFIG.model,
        sources,
        grounding,
        safety: { blocked: false, risks: riskList },
        traces: toolTrace,
      });
      emit("evidence", evidence);
      emit("done", {
        mode: "llm",
        model: CONFIG.model,
        safety: { blocked: false, risks: riskList },
        outputSafety: { passed: outputSafety.safe, summary: outputSafety.summary },
        evidenceSeal: evidence.seal,
        ...(grounding ? { grounding } : {}),
        ...(usage ? { usage } : {}),
      });
      return;
    }

    const parsedCalls = toolCalls.map((call) => {
      let args = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}");
      } catch {
        args = {};
      }
      return { call, name: call.function?.name || "unknown_tool", args };
    });
    // 同一批只读低风险工具并行执行；包含写操作/审批工具时保持顺序执行，避免竞态。
    const mustRunSerial = parsedCalls.some((item) => {
      const policy = getToolPolicy(item.name);
      return !policy || policy.requiresApproval || policy.riskLevel !== "low";
    });
    let results = [];
    if (!mustRunSerial && parsedCalls.length > 1) {
      const parallelTrace = {
        name: "parallel_tools",
        label: "并行工具调用",
        detail: `并行执行 ${parsedCalls.length} 个只读工具`,
        status: "done",
      };
      toolTrace.push(parallelTrace);
      emit("trace", parallelTrace);
      results = await Promise.all(parsedCalls.map((item) => executeTool(item.name, item.args, signal)));
    } else {
      for (const item of parsedCalls) results.push(await executeTool(item.name, item.args, signal));
    }

    parsedCalls.forEach((item, index) => {
      const { call, name } = item;
      const result = results[index];
      if (name === "search_knowledge" && result.results) {
        sources = result.results.map((entry) => ({
          id: entry.id,
          title: entry.title,
          type: entry.type,
          score: entry.score,
          snippet: String(entry.content || "").slice(0, 500),
        }));
      }
      const trace = {
        name,
        label: toolLabel(name),
        detail: toolDetail(name, result),
        status: result.ok ? "done" : "error",
        policy: result.policy?.summary,
        riskLevel: result.policy?.riskLevel,
      };
      toolTrace.push(trace);
      emit("trace", trace);
      if (!planEmitted && toolTrace.length >= 2) {
        emit("plan", buildPlan(toolTrace));
        planEmitted = true;
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
    });
  }
  throw new Error("工具调用轮次超过上限");
}

// OpenAI 兼容流式调用：所有工具轮次都以 stream=true 读取模型原生 token 并汇总 tool_calls。
async function callModelStream(messages, tools, onDelta, signal) {
  const { response, cleanup } = await requestModelCompletion(
    {
      model: CONFIG.model,
      messages,
      tools,
      tool_choice: "auto",
      temperature: 0.35,
      stream: true,
    },
    45_000,
    signal,
  );
  let reader = null;
  try {
    if (!response.body) throw new Error("模型未返回流式响应体");
    reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let content = "";
    let usage = null;
    const calls = new Map();

    const consumeFrame = (frame) => {
      const dataLines = frame
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim());
      if (!dataLines.length) return;
      const raw = dataLines.join("\n");
      if (!raw || raw === "[DONE]") return;
      let packet;
      try {
        packet = JSON.parse(raw);
      } catch {
        return;
      }
      if (packet?.usage) usage = packet.usage;
      const delta = packet?.choices?.[0]?.delta || {};
      if (delta.content) {
        content += delta.content;
        onDelta(delta.content);
      }
      for (const call of delta.tool_calls || []) {
        const index = call.index ?? 0;
        const entry = calls.get(index) || { id: "", type: "function", function: { name: "", arguments: "" } };
        if (call.id) entry.id = call.id;
        if (call.function?.name) entry.function.name += call.function.name;
        if (call.function?.arguments) entry.function.arguments += call.function.arguments;
        calls.set(index, entry);
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let split;
      while ((split = buffer.indexOf("\n\n")) !== -1) {
        const frame = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        consumeFrame(frame);
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) consumeFrame(buffer.replace(/\r\n/g, "\n"));

    return {
      choices: [{ message: { role: "assistant", content, tool_calls: [...calls.values()] } }],
      usage,
    };
  } finally {
    cleanup();
    if (reader) {
      try {
        await reader.cancel();
      } catch {
        /* 流已结束 */
      }
    }
  }
}

function chunkText(text, size = 6) {
  const chunks = [];
  for (let i = 0; i < text.length; i += size) chunks.push(text.slice(i, i + size));
  return chunks;
}

// 本地演示模式的可选节奏：DEMO_PACE_MS 为每 6 字分块的发送间隔（默认 0，不影响真实模型的原生流式）。
const DEMO_PACE_MS = Math.max(0, Math.min(200, Number(process.env.DEMO_PACE_MS || 0) || 0));
const DEMO_PACE_START_MS = Math.max(0, Math.min(5000, Number(process.env.DEMO_PACE_START_MS || 0) || 0));
const paceSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function emitDemoDeltas(text, emit, signal) {
  if (DEMO_PACE_START_MS > 0) await paceSleep(DEMO_PACE_START_MS);
  for (const chunk of chunkText(text)) {
    if (signal?.aborted) return;
    emit("delta", { text: chunk });
    if (DEMO_PACE_MS > 0) await paceSleep(DEMO_PACE_MS);
  }
}

async function runAgent(payload, signal) {
  const incomingMessages = Array.isArray(payload.messages) ? payload.messages : [];
  const sanitized = incomingMessages
    .filter((item) => item && ["user", "assistant"].includes(item.role))
    .slice(-12)
    .map((item) => ({
      role: item.role,
      content: String(item.content || "").slice(0, 12_000),
    }));

  if (!sanitized.length) throw new Error("消息不能为空");

  // 安全护栏：输入注入检测 + PII 脱敏，演示模式与真实模型模式同样生效。
  const latestPrompt = sanitized.at(-1).content;
  const safety = scanSafety(latestPrompt);
  const guardTrace = {
    name: "safety_guard",
    label: "安全护栏",
    detail: safety.summary,
    status: safety.safe ? "done" : "error",
  };

  if (!safety.safe) {
    return {
      mode: CONFIG.apiKey ? "llm" : "demo",
      content:
        "### 已拦截不安全请求\n\n检测到疑似提示词注入（" +
        safety.risks.map((risk) => risk.label).join("、") +
        "）。出于数据与系统安全考虑，本轮未执行工具调用。\n\n请重新描述你的**业务目标**，例如“生成竞品分析报告”，我会正常协助。",
      toolTrace: [guardTrace],
      sources: [],
      plan: ["输入安全检测", "识别风险意图", "拦截并给出安全提示"],
      safety: { blocked: true, risks: safety.risks },
    };
  }

  if (safety.risks.length) {
    sanitized[sanitized.length - 1].content = safety.masked;
  }

  if (!CONFIG.apiKey) {
    const demo = createDemoResponse(sanitized.at(-1).content);
    const demoSources = enrichSources(demo.sources);
    const outputSafety = scanOutputSafety(demo.content || "");
    const grounding = demoSources.length
      ? verifyGroundedness(outputSafety.sanitized, demoSources)
      : null;
    return {
      ...demo,
      sources: demoSources,
      content: outputSafety.sanitized,
      mode: "demo",
      toolTrace: [
        guardTrace,
        ...(demo.toolTrace || []),
        {
          name: "output_guard",
          label: "输出安全审查",
          detail: outputSafety.summary,
          status: outputSafety.safe ? "done" : "error",
        },
      ],
      safety: { blocked: false, risks: [...safety.risks, ...outputSafety.risks] },
      ...(grounding ? { grounding } : {}),
    };
  }

  const messages = [{ role: "system", content: SYSTEM_PROMPT }, ...sanitized];
  const toolTrace = [guardTrace];
  let sources = [];

  // A bounded tool loop prevents runaway calls while allowing multi-step work.
  for (let round = 0; round < 4; round += 1) {
    const completion = await callModel(messages, TOOLS, signal);
    const message = completion?.choices?.[0]?.message;
    if (!message) throw new Error("模型返回为空");

    const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
    messages.push(message);

    if (!toolCalls.length) {
      const outputSafety = scanOutputSafety(message.content || "任务已完成。");
      const grounding = sources.length ? verifyGroundedness(outputSafety.sanitized, sources) : null;
      toolTrace.push({
        name: "output_guard",
        label: "输出安全审查",
        detail: outputSafety.summary,
        status: outputSafety.safe ? "done" : "error",
      });
      return {
        mode: "llm",
        model: CONFIG.model,
        content: outputSafety.sanitized,
        toolTrace,
        sources,
        plan: buildPlan(toolTrace),
        safety: { blocked: false, risks: [...safety.risks, ...outputSafety.risks] },
        ...(grounding ? { grounding } : {}),
      };
    }

    for (const call of toolCalls) {
      let args = {};
      try {
        args = JSON.parse(call.function?.arguments || "{}");
      } catch {
        args = {};
      }

      const name = call.function?.name || "unknown_tool";
      const result = await executeTool(name, args, signal);
      if (name === "search_knowledge" && result.results) {
        sources = result.results.map((item) => ({
          id: item.id,
          title: item.title,
          type: item.type,
        }));
      }

      toolTrace.push({
        name,
        label: toolLabel(name),
        detail: toolDetail(name, result),
        status: result.ok ? "done" : "error",
        policy: result.policy?.summary,
        riskLevel: result.policy?.riskLevel,
      });

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: JSON.stringify(result),
      });
    }
  }

  throw new Error("工具调用轮次超过上限");
}

function buildPlan(toolTrace) {
  const plan = ["理解目标与交付标准"];
  toolTrace.forEach((tool) => plan.push(tool.label));
  plan.push("校验结果并生成交付物");
  return plan;
}

// 意图驱动的演示回复：问题里问了哪些维度，答案就覆盖哪些维度。
// 实现见 lib/demo-reply.mjs（前后端共享的纯函数引擎）。
function createDemoResponse(prompt) {
  return createDemoReply(prompt);
}

// 演示引擎只带来源元数据，这里补全知识库正文片段，供论断级证据核验与前端来源预览使用。
function metricSourceSnippet() {
  const p = METRICS.product;
  const g = METRICS.growth;
  const fmt = (value) => Number(value).toLocaleString("en-US");
  return [
    `产品运营指标：周活跃团队 ${fmt(p.activeTeams)}，环比增长 ${p.activeTeamsChange}%；`,
    `新用户激活率 ${p.activationRate}%，环比提升 ${p.activationChange} 个百分点；`,
    `周留存率 ${p.weeklyRetention}%，环比下降 ${Math.abs(p.retentionChange)} 个百分点；`,
    `第一增长渠道为${p.topChannel}，占新增团队 ${p.topChannelShare}%。`,
    `增长指标：新用户 ${fmt(g.newUsers)}，环比增长 ${g.newUsersChange}%；激活率 ${g.activationRate}%，邀请率 ${g.inviteRate}%。`
  ].join("");
}

function enrichSources(sources) {
  return (Array.isArray(sources) ? sources : []).map((item) => {
    if (item?.id === "metric-project") {
      return { ...item, snippet: metricSourceSnippet().slice(0, 800) };
    }
    const doc =
      KNOWLEDGE.find((entry) => entry.id === item?.id) ||
      KNOWLEDGE.find((entry) => entry.title === item?.title);
    return {
      ...item,
      snippet: String(item?.snippet || item?.content || doc?.content || "").slice(0, 800)
    };
  });
}

// ---------------------------------------------------------------------------
// MCP JSON-RPC 协议层
// 真正实现 initialize / tools/list / tools/call / resources/read / prompts/get，
// 让 MCP 不再只是静态清单，而是可被外部 Client 直接调用的协议端点。
// ---------------------------------------------------------------------------
const MCP_PROTOCOL_VERSION = "2025-06-18";

function mcpTools() {
  return MCP_SERVERS.flatMap((server) =>
    server.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      inputSchema: tool.inputSchema || { type: "object", properties: {} },
      _meta: { server: server.id, transport: server.transport, status: server.status },
    })),
  );
}

function mcpResources() {
  return MCP_SERVERS.flatMap((server) =>
    server.resources.map((uri) => ({
      uri,
      name: uri.split("://")[1] || uri,
      description: `${server.name} 提供的资源端点`,
      mimeType: "application/json",
      _meta: { server: server.id },
    })),
  );
}

function mcpPrompts() {
  return [
    { name: "weekly-report", description: "生成运营周报", arguments: [{ name: "scope", required: false }] },
    {
      name: "competitor-analysis",
      description: "生成竞品机会与风险分析",
      arguments: [{ name: "focus", required: false }],
    },
    {
      name: "knowledge-answer",
      description: "基于企业知识库回答业务问题",
      arguments: [{ name: "question", required: true }],
    },
  ];
}

function mcpReadResource(uri) {
  if (uri === "kb://documents") {
    return {
      uri,
      documents: KNOWLEDGE.map(({ id, title, type, updated }) => ({ id, title, type, updated })),
    };
  }
  if (uri === "kb://policies") {
    return { uri, documents: KNOWLEDGE.filter((doc) => doc.type === "制度规范") };
  }
  if (uri.startsWith("kb://doc/")) {
    const id = decodeURIComponent(uri.slice("kb://doc/".length));
    const doc = KNOWLEDGE.find((item) => item.id === id);
    if (!doc) throw Object.assign(new Error(`资源不存在：${uri}`), { rpcCode: -32602 });
    return { uri, ...doc };
  }
  if (uri === "data://metrics/product" || uri === "data://metrics/growth") {
    return { uri, metrics: METRICS[uri.endsWith("growth") ? "growth" : "product"] };
  }
  if (uri === "collab://channels") {
    return { uri, channels: ["feishu", "wecom", "email"] };
  }
  if (uri === "collab://approvals") {
    return { uri, approvals: ["create_follow_up", "send_notification"], policy: "写操作需人工确认" };
  }
  if (uri === "vision://uploads") {
    return { uri, policy: "图像仅在浏览器端提取像素特征，不上传原图" };
  }
  throw Object.assign(new Error(`资源不存在：${uri}`), { rpcCode: -32602 });
}

function mcpGetPrompt(name, args) {
  if (name === "weekly-report") {
    return {
      description: "运营周报生成模板",
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `请生成${args.scope || "本周"}运营周报，必须包含指标概览、异常归因、下一步行动。`,
          },
        },
      ],
    };
  }
  if (name === "competitor-analysis") {
    return {
      description: "竞品分析模板",
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `请围绕${args.focus || "低门槛与可观测性"}分析竞品机会与风险，并引用知识库证据。`,
          },
        },
      ],
    };
  }
  if (name === "knowledge-answer") {
    const question = String(args.question || "请概述企业知识库");
    return {
      description: "知识库问答模板",
      messages: [
        { role: "user", content: { type: "text", text: `先调用 kb_search 检索证据，再回答：${question}` } },
      ],
    };
  }
  throw Object.assign(new Error(`提示词不存在：${name}`), { rpcCode: -32602 });
}

async function handleMcpRpc(payload) {
  const single = /** @type {(request:any) => Promise<any>} */ (
    async (request) => {
      const id = request && Object.prototype.hasOwnProperty.call(request, "id") ? request.id : null;

      // serverId 显式指定时走真实 stdio MCP 子进程，与进程内协议演示区分开。
      if (request?.serverId === "nexa-stdio-mcp") {
        try {
          return await requestStdioMcp(request, { timeoutMs: 8000 });
        } catch (error) {
          return {
            jsonrpc: "2.0",
            id,
            error: { code: -32000, message: error?.message || "真实 MCP stdio 请求失败" },
          };
        }
      }

      const method = String(request?.method || "");
      const params = request?.params && typeof request.params === "object" ? request.params : {};
      try {
        if (request?.jsonrpc !== "2.0" || !method) {
          throw Object.assign(new Error("无效的 JSON-RPC 请求"), { rpcCode: -32600 });
        }

        /** @type {unknown} */
        let result = null;
        if (method === "initialize") {
          result = {
            protocolVersion: MCP_PROTOCOL_VERSION,
            capabilities: {
              tools: { listChanged: false },
              resources: { subscribe: false, listChanged: false },
              prompts: { listChanged: false },
              logging: {},
            },
            serverInfo: { name: "nexa-agent-workspace", version: "1.0.0" },
            instructions: "通过 tools/call 调用企业工具；写操作需先获得用户确认。",
          };
        } else if (method === "notifications/initialized" || method === "initialized") {
          result = null;
        } else if (method === "ping") {
          result = {};
        } else if (method === "tools/list") {
          result = { tools: mcpTools(), nextCursor: null };
        } else if (method === "tools/call") {
          const name = String(params.name || "");
          const definition = mcpTools().find((tool) => tool.name === name);
          if (!definition) throw Object.assign(new Error(`未知工具：${name}`), { rpcCode: -32602 });
          const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
          const output = await executeTool(name, args);
          result = {
            content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
            structuredContent: output,
            isError: !output.ok,
          };
        } else if (method === "resources/list") {
          result = { resources: mcpResources(), nextCursor: null };
        } else if (method === "resources/read") {
          result = {
            contents: [
              {
                uri: String(params.uri || ""),
                mimeType: "application/json",
                text: JSON.stringify(mcpReadResource(String(params.uri || "")), null, 2),
              },
            ],
          };
        } else if (method === "prompts/list") {
          result = { prompts: mcpPrompts(), nextCursor: null };
        } else if (method === "prompts/get") {
          result = mcpGetPrompt(String(params.name || ""), params.arguments || {});
        } else {
          throw Object.assign(new Error(`方法不存在：${method}`), { rpcCode: -32601 });
        }
        return { jsonrpc: "2.0", id, result };
      } catch (error) {
        return {
          jsonrpc: "2.0",
          id,
          error: { code: Number(error?.rpcCode) || -32603, message: error?.message || "内部错误" },
        };
      }
    }
  );

  return Array.isArray(payload) ? Promise.all(payload.map(single)) : single(payload);
}

// RAG 离线评测集来自 lib/knowledge-base.mjs（含单跳/多文档/同义改写/应拒答四类）。
function shouldAbstainFromRetrieval(result) {
  return calibrateRetrieval(result?.retrieved?.[0]).abstainRecommended;
}

async function evaluateRag(signal) {
  const startedAt = performance.now();
  const k = 5;
  let embeddingScoresByQuery = null;
  let embeddingActive = false;

  if (CONFIG.apiKey && CONFIG.embeddingModel) {
    try {
      const [chunkVectors, queryVectors] = await Promise.all([
        getChunkEmbeddings(signal),
        requestEmbeddings(
          RAG_EVAL_SET.map((item) => item.query),
          signal,
        ),
      ]);
      if (chunkVectors && queryVectors && queryVectors.length === RAG_EVAL_SET.length) {
        embeddingActive = true;
        embeddingScoresByQuery = queryVectors.map((queryVector) =>
          chunkVectors.map((chunkVector) => denseCosine(chunkVector, queryVector)),
        );
      }
    } catch (error) {
      console.warn("[RAG] 评测 Embedding 不可用，回退本地混合检索:", error.message);
    }
  }

  const avg = (list, field) =>
    list.length ? list.reduce((sum, row) => sum + Number(row[field] || 0), 0) / list.length : 0;

  const evaluateStrategy = (definition) => {
    const strategyStarted = performance.now();
    const rows = RAG_EVAL_SET.map((item, queryIndex) => {
      const options = { limit: k, strategy: definition.strategy, mmr: definition.mmr };
      if (definition.useEmbedding && embeddingScoresByQuery) {
        options.embeddingScores = embeddingScoresByQuery[queryIndex];
        options.retrievalLabel = CONFIG.embeddingModel;
      }
      const result = ragQuery(RAG_INDEX, item.query, options);
      const rankedDocs = [...new Set(result.retrieved.map((chunk) => chunk.docId))];
      const topScore = result.retrieved[0]?.score ?? 0;
      const topCoverage = result.retrieved[0]?.coverage ?? 0;
      const confidence = calibrateRetrieval(result.retrieved[0]);
      const abstained = confidence.abstainRecommended;
      const unanswerable = Boolean(item.unanswerable);
      const uniqueDocRate = result.retrieved.length ? rankedDocs.length / result.retrieved.length : 0;

      if (unanswerable) {
        return {
          query: item.query,
          expected: [],
          type: "unanswerable",
          unanswerable: true,
          abstained,
          topDoc: rankedDocs[0] || null,
          firstRank: -1,
          hit: abstained,
          hitsAt3: abstained,
          recall: abstained ? 1 : 0,
          reciprocalRank: abstained ? 1 : 0,
          ndcg: abstained ? 1 : 0,
          topScore,
          topCoverage,
          uniqueDocRate: Number(Math.min(1, uniqueDocRate).toFixed(3)),
          confidenceLevel: confidence.level,
          retrievalMode: result.retrievalMode,
        };
      }

      const ranks = item.expected
        .map((docId) => rankedDocs.indexOf(docId))
        .filter((rank) => rank >= 0)
        .sort((a, b) => a - b);
      const firstRank = ranks[0] ?? -1;
      const dcg = rankedDocs
        .slice(0, k)
        .reduce(
          (sum, docId, position) => sum + (item.expected.includes(docId) ? 1 / Math.log2(position + 2) : 0),
          0,
        );
      const idealCount = Math.min(item.expected.length, k);
      const idcg = Array.from({ length: idealCount }, (_, position) => 1 / Math.log2(position + 2)).reduce(
        (sum, value) => sum + value,
        0,
      );
      return {
        query: item.query,
        expected: item.expected,
        type: item.type || (item.expected.length > 1 ? "multi" : "single"),
        unanswerable: false,
        abstained: false,
        topDoc: rankedDocs[0] || null,
        firstRank,
        hit: firstRank >= 0,
        hitsAt3: ranks.some((rank) => rank < 3),
        recall: ranks.length / Math.max(1, item.expected.length),
        reciprocalRank: firstRank >= 0 ? 1 / (firstRank + 1) : 0,
        ndcg: idcg ? dcg / idcg : 0,
        topScore,
        topCoverage,
        uniqueDocRate: Number(Math.min(1, uniqueDocRate).toFixed(3)),
        confidenceLevel: confidence.level,
        retrievalMode: result.retrievalMode,
      };
    });

    const answerableRows = rows.filter((row) => !row.unanswerable);
    const negativeRows = rows.filter((row) => row.unanswerable);
    const categoryDefinitions = [
      { id: "single", label: "单跳事实" },
      { id: "multi", label: "多文档综合" },
      { id: "paraphrase", label: "同义改写" },
      { id: "unanswerable", label: "应拒答负样本" },
    ];
    const categories = {};
    for (const definition of categoryDefinitions) {
      const subset = rows.filter((row) => row.type === definition.id);
      if (!subset.length) continue;
      const positive = subset.filter((row) => !row.unanswerable);
      const negative = subset.filter((row) => row.unanswerable);
      categories[definition.id] = {
        label: definition.label,
        queries: subset.length,
        hitRate: Number(avg(positive, "hit").toFixed(3)),
        mrr: Number(avg(positive, "reciprocalRank").toFixed(3)),
        ndcgAt5: Number(avg(positive, "ndcg").toFixed(3)),
        abstentionRate: negative.length ? Number(avg(negative, "abstained").toFixed(3)) : 0,
      };
    }
    return {
      rows,
      categories,
      latencyMs: Math.round(performance.now() - strategyStarted),
      retrievalMode: rows[0]?.retrievalMode || "bm25+tfidf+local-vector-hybrid",
      metrics: {
        hitRate: Number(avg(answerableRows, "hit").toFixed(3)),
        hitRateAt3: Number(avg(answerableRows, "hitsAt3").toFixed(3)),
        mrr: Number(avg(answerableRows, "reciprocalRank").toFixed(3)),
        recallAt5: Number(avg(answerableRows, "recall").toFixed(3)),
        ndcgAt5: Number(avg(answerableRows, "ndcg").toFixed(3)),
        abstentionRate: Number(avg(negativeRows, "abstained").toFixed(3)),
        avgTopScore: Number(avg(answerableRows, "topScore").toFixed(3)),
        avgCoverage: Number(avg(answerableRows, "topCoverage").toFixed(3)),
        uniqueDocRate: Number(avg(answerableRows, "uniqueDocRate").toFixed(3)),
      },
    };
  };

  const strategyDefinitions = [
    { id: "bm25", label: "BM25-only", description: "纯词频饱和检索，作为基线", strategy: "bm25", mmr: false },
    { id: "tfidf", label: "TF-IDF-only", description: "余弦相似度基线", strategy: "tfidf", mmr: false },
    { id: "local-vector", label: "Local Vector", description: "本地字符 n-gram 向量基线", strategy: "local", mmr: false },
    {
      id: "hybrid",
      label: "Hybrid",
      description: "BM25 + TF-IDF + 本地向量 + 覆盖度",
      strategy: "hybrid",
      mmr: false,
    },
    {
      id: "hybrid-mmr",
      label: "Hybrid + MMR",
      description: "混合召回后进行多样性重排",
      strategy: "hybrid",
      mmr: true,
    },
  ];
  if (embeddingActive) {
    strategyDefinitions.push({
      id: "embedding",
      label: "Embedding + Hybrid",
      description: "稠密向量 + BM25 + TF-IDF + MMR",
      strategy: "hybrid",
      mmr: true,
      useEmbedding: true,
    });
  }

  const evaluatedStrategies = strategyDefinitions.map((definition) => {
    const evaluated = evaluateStrategy(definition);
    return { ...definition, ...evaluated };
  });
  const baseline = evaluatedStrategies.find((item) => item.id === "bm25");
  const main =
    evaluatedStrategies.find((item) => item.id === (embeddingActive ? "embedding" : "hybrid-mmr")) ||
    evaluatedStrategies[evaluatedStrategies.length - 1];

  return {
    ok: true,
    queries: RAG_EVAL_SET.length,
    answerableQueries: RAG_EVAL_SET.filter((item) => !item.unanswerable).length,
    unanswerableQueries: RAG_EVAL_SET.filter((item) => item.unanswerable).length,
    chunkCount: RAG_INDEX.total,
    documentCount: KNOWLEDGE.length,
    engine: embeddingActive ? "embedding+bm25+local-vector-hybrid+mmr" : "bm25+tfidf+local-vector-hybrid+mmr",
    embeddingActive,
    localVectorActive: true,
    embeddingModel: embeddingActive ? CONFIG.embeddingModel : "",
    latencyMs: Math.round(performance.now() - startedAt),
    categories: main.categories,
    calibration: {
      abstentionRule: "topScore < 0.50 且 coverage < 0.20 时建议拒答",
      confidenceLevels: ["high", "medium", "low"],
    },
    metrics: main.metrics,
    strategies: evaluatedStrategies.map((item) => ({
      id: item.id,
      label: item.label,
      description: item.description,
      retrievalMode: item.retrievalMode,
      latencyMs: item.latencyMs,
      ...item.metrics,
      hitRateLiftVsBm25: Number((item.metrics.hitRate - (baseline?.metrics.hitRate || 0)).toFixed(3)),
    })),
    rows: main.rows,
  };
}

function parseJsonLoose(text, fallback) {
  try {
    const match = String(text || "").match(/\[[\s\S]*\]|\{[\s\S]*\}/);
    return match ? JSON.parse(match[0]) : fallback;
  } catch {
    return fallback;
  }
}

function demoWorkflowPlan(goal) {
  const demo = createDemoReply(goal);
  const steps =
    Array.isArray(demo.plan) && demo.plan.length
      ? demo.plan
      : ["理解目标与约束", "检索企业知识与指标", "校验证据与风险", "生成结构化交付物"];
  const rawNodes = [
    { id: "trigger", role: "trigger", type: "trigger", title: "任务触发", description: goal.slice(0, 60) },
    {
      id: "planner",
      role: "planner",
      type: "agent",
      title: "任务规划",
      description: steps[0] || "拆解目标、约束与交付标准",
    },
    {
      id: "researcher",
      role: "researcher",
      type: "tool",
      title: "证据检索",
      description: "RAG 检索企业知识并读取业务指标",
    },
    {
      id: "reviewer",
      role: "reviewer",
      type: "condition",
      title: "质量审查",
      description: "核对引用、事实、风险与合规要求",
    },
    {
      id: "writer",
      role: "writer",
      type: "agent",
      title: "生成交付物",
      description: "基于证据输出结论、关键依据与下一步",
    },
    {
      id: "notify",
      role: "notify",
      type: "tool",
      title: "归档通知",
      description: "写入运行记录并同步相关负责人",
    },
  ];
  return rawNodes.map((node, index) => ({ ...node, index: String(index + 1).padStart(2, "0") }));
}

function normalizeWorkflowNodes(parsed, goal) {
  if (!Array.isArray(parsed) || !parsed.length) return null;
  const allowedRoles = new Set(["planner", "researcher", "reviewer", "writer", "notify"]);
  const allowedTypes = new Set(["agent", "tool", "condition"]);
  const generated = parsed
    .slice(0, 6)
    .map((item, index) => {
      const role = allowedRoles.has(String(item?.role))
        ? String(item.role)
        : index === 0
          ? "planner"
          : "writer";
      const type = allowedTypes.has(String(item?.type))
        ? String(item.type)
        : role === "researcher" || role === "notify"
          ? "tool"
          : role === "reviewer"
            ? "condition"
            : "agent";
      return {
        id: `${role}-${index + 1}`,
        role,
        type,
        title: String(item?.title || "执行节点")
          .trim()
          .slice(0, 24),
        description: String(item?.description || "执行任务步骤")
          .trim()
          .slice(0, 80),
      };
    })
    .filter((node) => node.title.length > 1);
  if (generated.length < 2) return null;
  let nodes = [
    {
      id: "trigger",
      role: "trigger",
      type: "trigger",
      title: "任务触发",
      description: goal.slice(0, 60),
    },
    ...generated,
  ];
  if (!nodes.some((node) => node.role === "notify")) {
    nodes.push({
      id: "notify",
      role: "notify",
      type: "tool",
      title: "归档通知",
      description: "写入运行记录并同步相关负责人",
    });
  }
  return nodes.map((node, index) => ({
    ...node,
    index: String(index + 1).padStart(2, "0"),
  }));
}

async function planWorkflow(payload, signal) {
  const goal = String(payload?.goal || payload?.prompt || "").trim();
  if (!goal) throw new Error("工作流目标不能为空");
  const safety = scanSafety(goal);
  if (!safety.safe) {
    throw new Error(`请求触发安全护栏：${safety.risks.map((risk) => risk.label).join("、")}`);
  }

  let mode = CONFIG.apiKey ? "llm" : "demo";
  let nodes = demoWorkflowPlan(goal);

  if (CONFIG.apiKey) {
    let lastError = "";
    let accepted = false;
    for (let attempt = 0; attempt < 2 && !accepted; attempt += 1) {
      try {
        const completion = await callModel(
          [
            {
              role: "system",
              content:
                "你是工作流架构师。根据用户目标设计 4-6 个可执行节点，只输出 JSON 数组，不要解释或使用代码块。每个节点包含：role（只能是 planner / researcher / reviewer / writer / notify）、type（只能是 agent / tool / condition）、title（中文短标题，不超过 12 字）、description（一句话职责，不超过 40 字）。" +
                (attempt > 0
                  ? "上次输出无法通过校验：本次必须返回严格 JSON 数组，且至少包含 4 个节点与合法 role/type。"
                  : ""),
            },
            { role: "user", content: goal },
          ],
          undefined,
          signal,
        );
        const parsed = parseJsonLoose(completion?.choices?.[0]?.message?.content, null);
        const normalized = normalizeWorkflowNodes(parsed, goal);
        if (normalized) {
          nodes = normalized;
          accepted = true;
          lastError = "";
        } else {
          lastError = "模型输出未通过节点 Schema 校验（需 4-6 个节点且 role/type 合法）";
        }
      } catch (error) {
        lastError = error.message;
      }
    }
    if (!accepted) {
      mode = "demo";
      console.warn("[Workflow] 规划模型输出不可用，已降级本地模板:", lastError);
    }
  }

  return { ok: true, mode, goal, nodes };
}

async function streamTeam(payload, emit, signal) {
  const mode = CONFIG.apiKey ? "llm" : "demo";
  emit("meta", {
    mode,
    model: mode === "llm" ? CONFIG.model : "local-demo",
    team: true,
    promptVersion: PROMPT_VERSION,
  });

  const messages = Array.isArray(payload.messages) ? payload.messages : [];
  const goal = String(
    payload.goal || payload.prompt || (messages.length ? messages.at(-1)?.content : "") || "",
  ).trim();
  if (!goal) throw new Error("任务目标不能为空");

  const safety = scanSafety(goal);
  const guard = {
    name: "safety_guard",
    label: "安全护栏",
    detail: safety.summary,
    status: safety.safe ? "done" : "error",
  };
  emit("trace", guard);
  if (!safety.safe) {
    emit("plan", ["输入安全检测", "拦截不安全请求"]);
    for (const chunk of chunkText("该请求触发安全护栏，未启动多智能体协作。请重新描述业务目标。"))
      emit("delta", { text: chunk });
    emit("done", { mode, team: true, blocked: true });
    return;
  }
  const safeGoal = safety.risks.length ? safety.masked : goal;
  const demo = createDemoReply(safeGoal);

  emit("handoff", { from: "user", to: "planner", task: "拆解任务目标、约束与交付标准", status: "running" });
  let plan = demo.plan || buildPlan(demo.toolTrace || []);
  if (mode === "llm") {
    try {
      const completion = await callModel(
        [
          {
            role: "system",
            content: "你是 Planner Agent。只输出 JSON 数组，内容为 3-5 个可执行步骤，不要解释。",
          },
          { role: "user", content: safeGoal },
        ],
        undefined,
        signal,
      );
      const parsed = parseJsonLoose(completion?.choices?.[0]?.message?.content, null);
      if (Array.isArray(parsed) && parsed.length) {
        plan = parsed
          .map((step) => {
            if (typeof step === "string") return step;
            if (step && typeof step === "object") {
              const candidate = [
                step.title,
                step.task,
                step.description,
                step.text,
                step.content,
                step.step,
              ].find((value) => typeof value === "string" && value.trim().length > 1);
              return candidate ? String(candidate).trim() : JSON.stringify(step).slice(0, 80);
            }
            return typeof step === "number" ? "" : String(step);
          })
          .filter((step) => step && step.length > 1)
          .slice(0, 6);
        if (!plan.length) plan = demo.plan || buildPlan(demo.toolTrace || []);
      }
    } catch (error) {
      emit("trace", { name: "planner_fallback", label: "规划降级", detail: error.message, status: "error" });
    }
  }
  emit("plan", plan);
  emit("handoff", {
    from: "planner",
    to: "researcher",
    task: "检索证据与读取指标",
    status: "done",
    output: `${plan.length} 个执行步骤`,
  });
  emit("handoff", {
    from: "researcher",
    to: "researcher",
    task: "调用工具收集可验证事实",
    status: "running",
  });

  const traces = [guard];
  let sources = [];
  const addSources = (items) => {
    const merged = new Map(sources.map((item) => [item.id, item]));
    for (const item of items || []) {
      if (item?.id)
        merged.set(item.id, { ...item, snippet: String(item.content || item.snippet || "").slice(0, 500) });
    }
    sources = [...merged.values()];
  };

  if (mode === "llm") {
    try {
      // Researcher 不再只调用一次模型：允许最多 2 轮工具调用与工具结果回填。
      const researchMessages = [
        {
          role: "system",
          content:
            "你是 Researcher Agent。涉及内部事实必须调用工具，不编造。根据工具结果决定是否补充检索，最后输出简短研究摘要。",
        },
        { role: "user", content: safeGoal },
      ];
      let researchNote = "";
      for (let round = 0; round < 2; round += 1) {
        const completion = await callModel(researchMessages, TOOLS, signal);
        const message = completion?.choices?.[0]?.message;
        if (!message) break;
        if (message.content) {
          researchNote = String(message.content).slice(0, 1200);
          emit("note", { role: "researcher", text: researchNote });
        }
        const calls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
        if (!calls.length) break;
        researchMessages.push(message);
        for (const call of calls) {
          let args = {};
          try {
            args = JSON.parse(call.function?.arguments || "{}");
          } catch {
            args = {};
          }
          const name = call.function?.name || "unknown_tool";
          const result = await executeTool(name, args, signal);
          if ((name === "search_knowledge" || name === "kb_search") && result.results) {
            sources = result.results.map((item) => ({
              id: item.id,
              title: item.title,
              type: item.type,
              score: item.score,
              snippet: String(item.content || "").slice(0, 500),
            }));
          }
          const trace = {
            name,
            label: toolLabel(name),
            detail: toolDetail(name, result),
            status: result.ok ? "done" : "error",
            policy: result.policy?.summary,
            riskLevel: result.policy?.riskLevel,
          };
          traces.push(trace);
          emit("trace", trace);
          researchMessages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result) });
        }
        emit("trace", {
          name: "researcher_loop",
          label: "研究循环",
          detail: `完成第 ${round + 1} 轮工具调用，证据来源 ${sources.length} 个`,
          status: "done",
        });
      }
    } catch (error) {
      emit("trace", {
        name: "researcher_fallback",
        label: "检索降级",
        detail: error.message,
        status: "error",
      });
    }
  } else {
    for (const trace of demo.toolTrace || []) {
      traces.push(trace);
      emit("trace", trace);
    }
    sources = enrichSources(demo.sources);
  }
  emit("sources", sources);
  emit("handoff", {
    from: "researcher",
    to: "reviewer",
    task: "核对证据覆盖度与风险",
    status: "done",
    output: `${sources.length} 个来源`,
  });
  emit("handoff", { from: "reviewer", to: "reviewer", task: "审查计划、证据和潜在遗漏", status: "running" });

  let gaps = [];
  let score = 0.9;
  const isSimpleChat = /^(你好|您好|嗨|hi|hello|hey|谢谢|感谢)[!！。.\s]*$/i.test(safeGoal);
  if (isSimpleChat) {
    gaps = [];
    score = 0.98;
  } else if (mode === "llm") {
    try {
      const completion = await callModel(
        [
          {
            role: "system",
            content:
              '你是 Reviewer Agent。审查交付是否覆盖目标、证据是否充分、风险是否提示。只输出 JSON：{"gaps":["..."],"score":0到1}。',
          },
          {
            role: "user",
            content: `目标：${safeGoal}\n计划：${JSON.stringify(plan)}\n来源：${JSON.stringify(sources)}`,
          },
        ],
        undefined,
        signal,
      );
      const parsed = parseJsonLoose(completion?.choices?.[0]?.message?.content, null);
      if (parsed && typeof parsed === "object") {
        gaps = Array.isArray(parsed.gaps) ? parsed.gaps.map(String).slice(0, 4) : [];
        score = Number(parsed.score) || 0.9;
      }
    } catch {
      /* 审查失败不阻断交付 */
    }
  } else {
    gaps = sources.length ? ["结论需结合具体业务数据复核"] : ["当前知识库未命中直接证据，建议补充文档"];
    score = sources.length ? 0.92 : 0.74;
  }
  // Reviewer 触发条件回环：发现证据缺口时自动回到 Researcher 补检索并复审一次。
  if (mode === "llm" && !isSimpleChat && (gaps.length > 0 || score < 0.82)) {
    emit("handoff", {
      from: "reviewer",
      to: "researcher",
      task: "根据审查缺口触发补充检索",
      status: "running",
      output: gaps.join("；") || `当前审查分 ${score.toFixed(2)}，需要补充证据`,
    });
    try {
      const supplement = await executeTool(
        "search_knowledge",
        {
          query: `${safeGoal}；重点补充：${gaps.join("；") || "关键结论的直接证据与数据口径"}`,
          limit: 3,
        },
        signal,
      );
      addSources(supplement.results || []);
      const loopTrace = {
        name: "review_replan",
        label: "审查后补检索",
        detail: supplement.ok
          ? `Reviewer 触发 Researcher 补充检索，当前证据 ${sources.length} 个`
          : `补充检索失败：${supplement.error || "未知错误"}`,
        status: supplement.ok ? "done" : "error",
      };
      traces.push(loopTrace);
      emit("trace", loopTrace);

      const revised = await callModel(
        [
          {
            role: "system",
            content:
              '你是 Reviewer Agent。基于补充后的证据重新审查，只输出 JSON：{"gaps":["..."],"score":0到1}。',
          },
          {
            role: "user",
            content: `目标：${safeGoal}\n计划：${JSON.stringify(plan)}\n补充后来源：${JSON.stringify(sources)}`,
          },
        ],
        undefined,
        signal,
      );
      const parsed = parseJsonLoose(revised?.choices?.[0]?.message?.content, null);
      if (parsed && typeof parsed === "object") {
        const revisedGaps = Array.isArray(parsed.gaps) ? parsed.gaps.map(String).slice(0, 4) : gaps;
        const revisedScore = Number(parsed.score);
        gaps = revisedGaps;
        if (Number.isFinite(revisedScore)) score = Math.max(score, Math.min(1, revisedScore));
      }
      emit("handoff", {
        from: "researcher",
        to: "reviewer",
        task: "补检索完成并进入复审",
        status: "done",
        output: `${sources.length} 个来源`,
      });
    } catch (error) {
      emit("trace", {
        name: "review_replan_fallback",
        label: "审查回环降级",
        detail: error.message,
        status: "error",
      });
    }
  }

  const review = { gaps, score: Number(score.toFixed(2)), passed: Number(score) >= 0.7 };
  emit("review", review);
  emit("handoff", {
    from: "reviewer",
    to: "writer",
    task: "生成结构化交付物",
    status: "done",
    output: `审查分 ${review.score}`,
  });
  emit("handoff", { from: "writer", to: "writer", task: "按审查意见输出最终中文交付物", status: "running" });

  let emittedChars = 0;
  let writerOutput = "";
  let writerDisplayed = "";
  const writerGuard = createOutputStreamGuard();
  if (mode === "llm") {
    const writerMessages = [
      {
        role: "system",
        content:
          "你是 Writer Agent。基于已收集证据写最终中文交付物：先结论，再关键依据，再风险与下一步。不得编造未提供的数字。若审查有缺口，明确标注待补充。",
      },
      {
        role: "user",
        content: `目标：${safeGoal}\n计划：${JSON.stringify(plan)}\n来源：${JSON.stringify(sources)}\n审查缺口：${JSON.stringify(gaps)}`,
      },
    ];
    try {
      await callModelStream(
        writerMessages,
        undefined,
        (text) => {
          emittedChars += text.length;
          writerOutput += text;
          writerGuard.push(text, (safe) => emit("delta", { text: safe }));
        },
        signal,
      );
    } catch (error) {
      emit("trace", { name: "writer_fallback", label: "写作降级", detail: error.message, status: "error" });
    }
  }
  const writerFlushed = writerGuard.flush((safe) => {
    if (safe) emit("delta", { text: safe });
  });
  writerDisplayed += writerFlushed.text;
  if (!emittedChars) {
    const suffix = gaps.length ? `\n\n**待补充**：${gaps.join("；")}` : "";
    writerOutput = (demo.content || "任务已完成。") + suffix;
    await emitDemoDeltas(writerOutput, emit, signal);
    writerDisplayed = writerOutput;
  }
  const outputSafety = guardStreamedOutput(writerDisplayed, emit);
  const finalOutput = outputSafety.sanitized;
  const grounding = sources.length ? verifyGroundedness(finalOutput, sources) : null;
  if (grounding) emit("grounding", grounding);
  const teamRiskList = [...safety.risks, ...outputSafety.risks];
  const evidence = buildAgentEvidence({
    question: safeGoal,
    answer: finalOutput,
    mode,
    model: mode === "llm" ? CONFIG.model : "local-demo",
    sources,
    grounding,
    safety: { blocked: false, risks: teamRiskList },
    review,
    traces,
  });
  emit("evidence", evidence);
  emit("handoff", { from: "writer", to: "user", task: "交付最终结果", status: "done" });
  emit("done", {
    mode,
    team: true,
    review,
    sources: sources.length,
    safety: { blocked: false, risks: teamRiskList },
    outputSafety: { passed: outputSafety.safe, summary: outputSafety.summary },
    evidenceSeal: evidence.seal,
    ...(grounding ? { grounding } : {}),
  });
}

async function compareRagStrategies(query, limit = 4, signal) {
  const text = String(query || "").trim();
  if (!text) throw new Error("检索问题不能为空");
  const safeLimit = Math.min(Math.max(Number(limit) || 4, 1), 5);
  let embeddingScores = null;
  if (CONFIG.apiKey && CONFIG.embeddingModel) {
    try {
      const [chunkVectors, queryVectors] = await Promise.all([
        getChunkEmbeddings(signal),
        requestEmbeddings([text], signal),
      ]);
      if (chunkVectors && queryVectors?.[0]?.length) {
        embeddingScores = chunkVectors.map((vector) => denseCosine(vector, queryVectors[0]));
      }
    } catch (error) {
      console.warn("[RAG] 策略对比 Embedding 不可用，使用本地策略:", error.message);
    }
  }

  const definitions = [
    { id: "bm25", label: "BM25-only", description: "词频饱和基线", strategy: "bm25", mmr: false },
    { id: "tfidf", label: "TF-IDF-only", description: "向量余弦基线", strategy: "tfidf", mmr: false },
    { id: "local-vector", label: "Local Vector", description: "本地字符 n-gram 向量基线", strategy: "local", mmr: false },
    {
      id: "hybrid",
      label: "Hybrid",
      description: "BM25 + TF-IDF + 本地向量 + 覆盖度",
      strategy: "hybrid",
      mmr: false,
    },
    {
      id: "hybrid-mmr",
      label: "Hybrid + MMR",
      description: "混合召回 + 多样性重排",
      strategy: "hybrid",
      mmr: true,
    },
  ];
  if (embeddingScores) {
    definitions.push({
      id: "embedding",
      label: "Embedding + Hybrid",
      description: "稠密向量 + BM25 + TF-IDF + MMR",
      strategy: "hybrid",
      mmr: true,
      embeddingScores,
    });
  }

  const strategies = definitions.map((definition) => {
    const started = performance.now();
    const result = ragQuery(RAG_INDEX, text, {
      limit: safeLimit,
      strategy: definition.strategy,
      mmr: definition.mmr,
      ...(definition.embeddingScores
        ? { embeddingScores: definition.embeddingScores, retrievalLabel: CONFIG.embeddingModel }
        : {}),
    });
    return {
      id: definition.id,
      label: definition.label,
      description: definition.description,
      retrievalMode: result.retrievalMode,
      mmrApplied: Boolean(result.mmrApplied),
      latencyMs: Number((performance.now() - started).toFixed(2)),
      topScore: result.retrieved[0]?.score ?? 0,
      uniqueDocuments: new Set(result.retrieved.map((item) => item.docId)).size,
      confidence: result.confidence,
      retrieved: result.retrieved.map((item) => ({
        id: item.id,
        docId: item.docId,
        title: item.title,
        type: item.type,
        rank: item.rank,
        score: item.score,
        bm25: item.bm25,
        similarity: item.similarity,
        coverage: item.coverage,
        mmrScore: item.mmrScore,
        diversityPenalty: item.diversityPenalty,
        ...(item.localSimilarity !== undefined ? { localSimilarity: item.localSimilarity } : {}),
        ...(item.embeddingSimilarity !== undefined ? { embeddingSimilarity: item.embeddingSimilarity } : {}),
      })),
    };
  });
  const recommended =
    strategies.find((item) => item.id === (embeddingScores ? "embedding" : "hybrid-mmr")) || strategies[0];

  return {
    ok: true,
    query: text,
    limit: safeLimit,
    embeddingActive: Boolean(embeddingScores),
    strategies,
    recommendation: {
      strategy: recommended.id,
      label: recommended.label,
      reason: embeddingScores
        ? "已融合语义向量并启用 MMR 多样性重排"
        : "无需外部模型即可兼顾词法召回与证据多样性，建议作为默认策略",
    },
  };
}

function runNameFromPayload(payload, fallback = "Agent 任务") {
  const messages = Array.isArray(payload?.messages) ? payload.messages : [];
  const lastUser = [...messages].reverse().find((item) => item?.role === "user");
  const raw = payload?.goal || payload?.prompt || lastUser?.content || fallback;
  return String(raw).replace(/\s+/g, " ").trim().slice(0, 82) || fallback;
}

function instrumentRunEmitter(rawEmit, contextFactory) {
  const startedAt = performance.now();
  const collector = {
    mode: "demo",
    traces: [],
    sources: 0,
    review: null,
    usage: null,
    events: [],
    outputChars: 0,
    outputPreview: "",
    firstDeltaAt: null,
    evidence: null,
  };
  let recorded = false;

  const pushEvent = (event, label, detail, status = "done") => {
    if (collector.events.length >= 46) return;
    collector.events.push({
      t: Math.round(performance.now() - startedAt),
      event,
      label: String(label || "执行步骤").slice(0, 60),
      detail: String(detail || "").slice(0, 220),
      status: ["done", "running", "error"].includes(status) ? status : "done",
    });
  };

  const finalize = (status, detail = "") => {
    if (recorded) return;
    recorded = true;
    const context = typeof contextFactory === "function" ? contextFactory() : contextFactory || {};
    recordRuntimeRun({
      name: context.name || "Agent 任务",
      agent: context.agent || "NEXA Agent",
      trigger: context.trigger || "实时对话",
      status,
      durationMs: performance.now() - startedAt,
      mode: collector.mode,
      sources: collector.sources,
      usage: collector.usage,
      review: collector.review,
      trace: detail
        ? [...collector.traces, { name: "diagnostics", label: "运行诊断", detail, status: "error" }]
        : collector.traces,
      events: collector.events,
      outputPreview: collector.outputPreview,
      outputChars: collector.outputChars,
      evidence: collector.evidence,
    });
  };

  const emit = (event, data) => {
    if (event === "meta" && data?.mode) {
      collector.mode = data.mode;
      pushEvent(
        "meta",
        "开始执行",
        `模式 ${data.mode}${data.model ? " · " + data.model : ""}${data.team ? " · 多智能体协作" : ""}`,
        "running",
      );
    }
    if (event === "plan" && Array.isArray(data)) {
      pushEvent("plan", "生成执行计划", `${data.length} 步：${data.join(" → ")}`);
    }
    if (event === "trace" && data) {
      collector.traces.push(data);
      pushEvent(
        "trace",
        data.label || data.name || "工具步骤",
        data.detail || "",
        data.status === "error" ? "error" : data.status === "running" ? "running" : "done",
      );
    }
    if (event === "handoff" && data) {
      pushEvent(
        "handoff",
        `${data.from || "agent"} → ${data.to || "agent"}`,
        `${data.task || "角色交接"}${data.output ? " · " + data.output : ""}`,
        data.status === "done" ? "done" : "running",
      );
    }
    if (event === "sources") {
      collector.sources = Array.isArray(data) ? data.length : Math.max(0, Number(data) || 0);
      const titles = Array.isArray(data)
        ? data
            .slice(0, 3)
            .map((item) => item?.title)
            .filter(Boolean)
        : [];
      pushEvent(
        "sources",
        "收集证据来源",
        collector.sources
          ? `命中 ${collector.sources} 条${titles.length ? "：" + titles.join("、") : ""}`
          : "未命中知识库来源",
      );
    }
    if (event === "note" && data?.text) {
      pushEvent("note", "Researcher 研究摘要", String(data.text).slice(0, 200));
    }
    if (event === "review" && data) {
      const gaps =
        Array.isArray(data.gaps) && data.gaps.length ? "缺口：" + data.gaps.join("；") : "未发现明显缺口";
      pushEvent("review", "Reviewer 审查", `评分 ${Number(data.score || 0).toFixed(2)} · ${gaps}`);
    }
    if (event === "delta" && data?.text) {
      if (collector.firstDeltaAt === null) {
        collector.firstDeltaAt = performance.now();
        pushEvent("delta", "开始流式生成回答", "模型已返回首个 token", "running");
      }
      const text = String(data.text);
      collector.outputChars += text.length;
      if (collector.outputPreview.length < 320) {
        collector.outputPreview = (collector.outputPreview + text).slice(0, 320);
      }
    }
    if (event === "grounding" && data) {
      pushEvent(
        "grounding",
        "论断级证据核验",
        data.note || `${data.supportedClaims}/${data.totalClaims} 条论断有证据支撑`,
      );
    }
    if (event === "evidence" && data && typeof data === "object") {
      collector.evidence = data;
      pushEvent(
        "evidence",
        "封存可验证证据包",
        `封存码 ${String(data.seal || "").slice(0, 16)}… · ${Array.isArray(data.sources) ? data.sources.length : 0} 条来源 · SHA-256`,
      );
    }
    if (event === "usage" && data) collector.usage = data;
    if (event === "done" && data && typeof data === "object") {
      if (data.mode) collector.mode = data.mode;
      if (Number.isFinite(Number(data.sources)) && !Array.isArray(data.sources)) {
        collector.sources = Math.max(0, Number(data.sources));
      }
      if (data.usage) collector.usage = data.usage;
      if (data.review) collector.review = data.review;
      const blocked = Boolean(data.blocked || data.safety?.blocked);
      pushEvent(
        "done",
        blocked ? "请求已被安全护栏拦截" : "执行完成",
        `${collector.mode === "llm" ? "LLM 模式" : "演示模式"} · 证据 ${collector.sources} 条 · 输出 ${collector.outputChars} 字`,
        blocked ? "error" : "done",
      );
      finalize(blocked ? "failed" : "success");
    }
    if (event === "error") {
      pushEvent("error", "执行错误", String(data?.message || "流式执行异常"), "error");
      finalize("failed", String(data?.message || "流式执行异常"));
    }
    rawEmit(event, data);
  };
  emit.close = rawEmit.close;
  return emit;
}

async function handleApi(request, response, pathname) {
  if (pathname === "/api/health" && request.method === "GET") {
    sendJson(response, 200, {
      ok: true,
      mode: CONFIG.apiKey ? "llm" : "demo",
      model: CONFIG.apiKey ? CONFIG.model : "local-demo",
      embeddingModel: CONFIG.embeddingModel || "",
      tools: TOOLS.map((tool) => tool.function.name),
      capabilities: [
        "llm-tool-calling",
        "native-token-streaming",
        "rag-hybrid-retrieval",
        "rag-mmr-diversity",
        "rag-multi-query-rrf",
        "rag-confidence-calibration",
        "embedding-rag-optional",
        "rag-evaluation",
        "rag-strategy-benchmark",
        "safety-guard",
        "output-guard",
        "tool-policy-engine",
        "tool-schema-validation",
        "mcp-protocol",
        "mcp-jsonrpc",
        "mcp-real-stdio",
        "runtime-task-persistence",
        "human-approval-workflow",
        "multi-agent-team",
        "real-workflow-orchestration",
        "nl2workflow",
        "knowledge-ingestion",
        "privacy-data-export",
        "privacy-data-erasure",
        "runtime-run-ledger",
        "multimodal",
        "sse-streaming",
        "real-vision",
        "runtime-model-config",
        "asset-compression",
        "etag-caching",
        "es-module-frontend",
        "high-contrast-theme",
        "claim-level-grounding",
        "audit-hash-chain",
        "run-replay-timeline",
        "redteam-regression-suite",
        "measured-roi-ledger",
        "structured-output-repair",
        "local-vector-hybrid",
        "conflict-aware-rag",
        "evidence-bundle-seal",
        "streaming-output-guard",
        "obfuscation-normalization",
        "parallel-readonly-tools",
        "url-ingest-ssrf-guard",
      ],
      ragDocuments: KNOWLEDGE.length,
      ragChunks: RAG_INDEX.total,
      ragRetrievalMode:
        CONFIG.apiKey && CONFIG.embeddingModel
          ? "embedding+bm25-local-vector-hybrid"
          : "bm25+tfidf+local-vector-hybrid",
      ragStrategies: ["bm25", "tfidf", "local-vector", "hybrid", "hybrid-mmr", "embedding-optional"],
      toolPolicies: toolPolicyManifest().length,
      mcpTools: MCP_SERVERS.reduce((sum, server) => sum + server.tools.length, 0) + 4,
      updatedAt: new Date().toISOString(),
    });
    return true;
  }

  // 任务与审批动作中心：Agent 写操作真实落盘，人工审核后才能进入完成态/发送队列。
  if (pathname === "/api/tasks" && request.method === "GET") {
    sendJson(response, 200, { ok: true, tasks: listRuntimeTasks(), total: RUNTIME_STATE.tasks.length });
    return true;
  }
  if (pathname === "/api/tasks" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const task = createRuntimeTask(payload);
      sendJson(response, 200, { ok: true, task });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }
  if (pathname === "/api/tasks/update" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const task = updateRuntimeTask(String(payload.id || ""), payload);
      sendJson(response, 200, { ok: true, task });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }
  if (pathname === "/api/approvals" && request.method === "GET") {
    sendJson(response, 200, { ok: true, approvals: listRuntimeApprovals() });
    return true;
  }
  if (pathname === "/api/approvals/decision" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const approval = decideRuntimeApproval(String(payload.id || ""), String(payload.decision || ""));
      sendJson(response, 200, { ok: true, approval });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }
  if (pathname === "/api/audit" && request.method === "GET") {
    sendJson(response, 200, { ok: true, audit: RUNTIME_STATE.audit.slice(0, 100) });
    return true;
  }
  if (pathname === "/api/audit/verify" && request.method === "GET") {
    sendJson(response, 200, verifyAuditChain());
    return true;
  }
  if (pathname === "/api/roi/measured" && request.method === "GET") {
    const url = new URL(request.url || "/api/roi/measured", "http://localhost");
    sendJson(response, 200, buildMeasuredRoi(url.searchParams.get("baseline") || 12));
    return true;
  }
  // 可验证证据包校验：重算封存哈希、回答哈希与来源哈希，任何篡改都会导致 valid=false。
  if (pathname === "/api/evidence/verify" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const bundle = payload?.bundle && typeof payload.bundle === "object" ? payload.bundle : payload;
      sendJson(response, 200, verifyEvidenceBundle(bundle));
    } catch (error) {
      sendJson(response, 400, { ok: false, valid: false, error: error.message, checks: [] });
    }
    return true;
  }

  if (pathname === "/api/evidence/spec" && request.method === "GET") {
    sendJson(response, 200, {
      ok: true,
      schema: "nexa-evidence-bundle/2.0",
      algorithm: "SHA-256",
      canonicalization: "sorted-key-json",
      fields: ["question", "answer", "sources", "grounding", "safety", "review", "prompt", "policy", "traces", "manifest", "seal"],
      verifyEndpoint: "POST /api/evidence/verify",
      note: "导出的证据包可离线重算 SHA-256 封存哈希；服务端 /api/evidence/verify 提供同一算法校验。",
    });
    return true;
  }

  // 论断级证据核验：可直接传入回答与来源，或只传 query 由服务端检索后核验。
  if (pathname === "/api/verify" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const answer = String(payload.answer || payload.text || "");
      let sources = Array.isArray(payload.sources) ? payload.sources : [];
      if (!sources.length && payload.query) {
        const retrieved = await retrieveKnowledge(String(payload.query), 4);
        sources = retrieved.retrieved.map((item) => ({
          title: item.title,
          snippet: item.content,
        }));
      }
      if (!answer.trim()) throw new Error("待核验回答不能为空");
      sendJson(response, 200, { ok: true, ...verifyGroundedness(answer, sources) });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  if (pathname === "/api/runs" && request.method === "GET") {
    const runs = listRuntimeRuns();
    sendJson(response, 200, {
      ok: true,
      runs,
      total: runs.length,
      sealed: runs.filter((run) => Boolean(run.evidenceSeal)).length,
    });
    return true;
  }
  if (pathname === "/api/runs/evidence" && request.method === "GET") {
    const url = new URL(request.url || "/api/runs/evidence", "http://localhost");
    const runId = url.searchParams.get("id") || "";
    const run = RUNTIME_STATE.runs.find((item) => item.id === runId);
    if (!run?.evidence) {
      sendJson(response, 404, { ok: false, error: "该运行尚未封存证据包" });
      return true;
    }
    sendJson(response, 200, { ok: true, runId: run.id, evidence: run.evidence });
    return true;
  }
  if (pathname === "/api/runs/clear" && request.method === "POST") {
    try {
      const result = clearRuntimeRuns();
      sendJson(response, 200, { ok: true, ...result });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }
  if (pathname === "/api/tools/policy" && request.method === "GET") {
    const policies = toolPolicyManifest();
    sendJson(response, 200, {
      ok: true,
      policies,
      summary: {
        total: policies.length,
        readOnly: policies.filter((item) => item.sideEffect === "read").length,
        approvalRequired: policies.filter((item) => item.requiresApproval).length,
        schemaValidated: policies.length,
      },
    });
    return true;
  }
  if (pathname === "/api/privacy/export" && request.method === "GET") {
    try {
      sendJson(response, 200, exportUserData());
    } catch (error) {
      sendJson(response, 500, { ok: false, error: error.message });
    }
    return true;
  }

  // 知识库管理：列出服务端知识文档，支持用户上传文本持久化并实时重建 RAG 索引。
  if (pathname === "/api/knowledge/list" && request.method === "GET") {
    sendJson(response, 200, {
      ok: true,
      documents: listKnowledge(),
      documentCount: KNOWLEDGE.length,
      chunkCount: RAG_INDEX.total,
    });
    return true;
  }

  if (pathname === "/api/knowledge/ingest" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const result = ingestKnowledge(payload);
      sendJson(response, 200, { ok: true, ...result });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  // 网页导入：服务端抓取并抽取正文，仅允许公网 http/https，阻断 SSRF 与内网探测。
  if (pathname === "/api/knowledge/ingest-url" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const result = await ingestKnowledgeFromUrl(payload.url || "");
      sendJson(response, 200, { ok: true, ...result });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  if (pathname === "/api/knowledge/delete" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const result = deleteKnowledge(payload.id);
      sendJson(response, 200, { ok: true, ...result });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  // 自然语言生成可执行工作流：LLM 可用时生成节点，否则使用结构一致的演示模板。
  if (pathname === "/api/workflow/plan" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const abort = new AbortController();
      const onClose = () => {
        if (!response.writableEnded) abort.abort();
      };
      response.on("close", onClose);
      try {
        const result = await planWorkflow(payload, abort.signal);
        if (!response.writableEnded) sendJson(response, 200, result);
      } finally {
        response.off("close", onClose);
      }
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  // RAG 检索：暴露完整检索链路（分块 / 向量 / 相似度 / 重排 / 上下文）供前端可视化。
  if (pathname === "/api/rag/query" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const limit = Math.min(Math.max(Number(payload.limit) || 4, 1), 8);
      const result = await retrieveKnowledge(payload.query || "", limit);
      const conflictReport = detectKnowledgeConflicts(result.retrieved);
      sendJson(response, 200, {
        ok: true,
        ...result,
        conflicts: conflictReport.conflicts,
        conflictSummary: {
          method: conflictReport.method,
          checkedChunks: conflictReport.checkedChunks,
          factCount: conflictReport.factCount,
          conflictCount: conflictReport.conflictCount,
        },
        indexChunks: RAG_INDEX.total,
        documentCount: KNOWLEDGE.length,
      });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  // RAG 策略消融对比：同一问题分别跑 BM25 / TF-IDF / Hybrid / MMR / Embedding。
  if (pathname === "/api/rag/compare" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const result = await compareRagStrategies(payload.query || "", payload.limit || 4);
      sendJson(response, 200, result);
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  // 安全红队自动化回归：45 条对抗与正常样例，输出通过率与逐条明细。
  if (pathname === "/api/safety/redteam" && request.method === "GET") {
    sendJson(response, 200, runRedTeamSuite());
    return true;
  }

  // 安全护栏扫描：输入/输出内容与 PII 检测。
  if (pathname === "/api/safety/scan" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const scan =
        payload.mode === "output" ? scanOutputSafety(payload.text || "") : scanSafety(payload.text || "");
      sendJson(response, 200, { ok: true, ...scan });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  // 运行时模型配置：查看当前状态 / 现场切换真实模型（密钥不回传）。
  if (pathname === "/api/config/model") {
    if (request.method === "GET") {
      sendJson(response, 200, { ok: true, ...modelConfigView() });
      return true;
    }
    if (request.method === "POST") {
      try {
        const payload = await readJson(request);
        sendJson(response, 200, { ok: true, ...applyModelConfig(payload) });
      } catch (error) {
        sendJson(response, 400, { ok: false, error: error.message });
      }
      return true;
    }
  }

  // RAG 离线评测：带标准答案的业务问题集，输出命中率 / MRR / Recall@5。
  if (pathname === "/api/rag/evaluate" && request.method === "GET") {
    sendJson(response, 200, await evaluateRag());
    return true;
  }

  // MCP 协议清单：真实 stdio Server 握手成功后动态加入清单。
  if (pathname === "/api/mcp/manifest" && request.method === "GET") {
    const base = mcpManifest();
    let liveProbe = null;
    try {
      liveProbe = await probeStdioMcp({ sample: false, timeoutMs: 8000 });
    } catch (error) {
      liveProbe = { ok: false, transport: "stdio", error: error.message };
    }
    const servers = [...base.servers];
    if (liveProbe?.ok) {
      servers.unshift({
        id: "nexa-stdio-mcp",
        name: "NEXA 企业知识 MCP Server（真实 stdio）",
        transport: "stdio",
        status: "connected",
        description: "由独立 Node.js 子进程运行，完成 initialize、tools/list 与 tools/call 握手。",
        tools: liveProbe.tools.map((tool) => ({
          name: tool.name,
          description: tool.description,
          inputSchema: tool.inputSchema,
        })),
        resources: ["kb://documents", "data://metrics/product", "data://metrics/growth"],
        uptime: "live",
        live: {
          verified: true,
          protocolVersion: liveProbe.protocolVersion,
          serverInfo: liveProbe.serverInfo,
          latencyMs: liveProbe.latencyMs,
          verifiedAt: liveProbe.verifiedAt,
        },
      });
    }
    const toolCount = servers.reduce((sum, server) => sum + (server.tools?.length || 0), 0);
    sendJson(response, 200, {
      ok: true,
      ...base,
      serverCount: servers.length,
      toolCount,
      servers,
      liveProbe: liveProbe?.ok
        ? {
            verified: true,
            protocolVersion: liveProbe.protocolVersion,
            serverInfo: liveProbe.serverInfo,
            latencyMs: liveProbe.latencyMs,
            verifiedAt: liveProbe.verifiedAt,
          }
        : { verified: false, error: liveProbe?.error || "MCP stdio 未连接" },
    });
    return true;
  }

  if (pathname === "/api/mcp/live/probe" && request.method === "GET") {
    try {
      const probe = await probeStdioMcp({ sample: true, timeoutMs: 8000 });
      sendJson(response, 200, probe);
    } catch (error) {
      sendJson(response, 503, { ok: false, error: error.message, transport: "stdio" });
    }
    return true;
  }

  // MCP JSON-RPC 2.0 端点：外部 Client 可直接 initialize 并列工具、读资源、调工具。
  if (pathname === "/api/mcp/jsonrpc") {
    if (request.method === "GET") {
      sendJson(response, 200, {
        ok: true,
        endpoint: "/api/mcp/jsonrpc",
        protocolVersion: MCP_PROTOCOL_VERSION,
        methods: [
          "initialize",
          "ping",
          "tools/list",
          "tools/call",
          "resources/list",
          "resources/read",
          "prompts/list",
          "prompts/get",
        ],
      });
      return true;
    }
    if (request.method === "POST") {
      try {
        const payload = await readJson(request);
        sendJson(response, 200, await handleMcpRpc(payload));
      } catch (error) {
        sendJson(response, 400, {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: `解析错误：${error.message}` },
        });
      }
      return true;
    }
  }

  // 多模态图片理解：真实视觉模型优先，降级为真实像素特征分析。
  if (pathname === "/api/multimodal/analyze" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const analysis = await analyzeVision(payload);
      sendJson(response, 200, { ok: true, ...analysis });
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  if (pathname === "/api/audio/transcribe" && request.method === "POST") {
    try {
      const payload = await readJson(request, 7_000_000);
      const result = await transcribeAudio(payload);
      sendJson(response, 200, result);
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  if (pathname === "/api/multimodal/fuse" && request.method === "POST") {
    try {
      const payload = await readJson(request);
      const result = await fuseMultimodal(payload);
      sendJson(response, 200, result);
    } catch (error) {
      sendJson(response, 400, { ok: false, error: error.message });
    }
    return true;
  }

  // 真实 SSE 流式 Agent：以 text/event-stream 逐事件推送规划 / 工具轨迹 / 正文增量。
  if (pathname === "/api/agent/stream" && request.method === "POST") {
    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const abort = new AbortController();
    const onClose = () => {
      if (!response.writableEnded) abort.abort();
    };
    response.on("close", onClose);
    const rawEmit = createEmitter(response);
    let payload = {};
    const emit = instrumentRunEmitter(rawEmit, () => ({
      name: runNameFromPayload(payload, "实时对话"),
      agent: "NEXA Agent",
      trigger: "实时对话",
    }));
    try {
      payload = await readJson(request);
      await streamAgent(payload, emit, abort.signal);
    } catch (error) {
      if (!abort.signal.aborted) {
        console.error("[Agent:stream]", error.message);
        emit("error", { message: error.message });
      }
    } finally {
      response.off("close", onClose);
      emit.close();
      if (!response.writableEnded) response.end();
    }
    return true;
  }

  // 多智能体协作 SSE：角色交接、计划、证据、审查与最终正文分帧推送。
  if (pathname === "/api/agent/team/stream" && request.method === "POST") {
    response.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    const abort = new AbortController();
    const onClose = () => {
      if (!response.writableEnded) abort.abort();
    };
    response.on("close", onClose);
    const rawEmit = createEmitter(response);
    let payload = {};
    const emit = instrumentRunEmitter(rawEmit, () => ({
      name: runNameFromPayload(payload, "多智能体任务"),
      agent: "NEXA 多智能体",
      trigger: "真实工作流",
    }));
    try {
      payload = await readJson(request);
      await streamTeam(payload, emit, abort.signal);
    } catch (error) {
      if (!abort.signal.aborted) {
        console.error("[Agent:team]", error.message);
        emit("error", { message: error.message });
      }
    } finally {
      response.off("close", onClose);
      emit.close();
      if (!response.writableEnded) response.end();
    }
    return true;
  }

  if (pathname === "/api/agent/run" && request.method === "POST") {
    const startedAt = performance.now();
    let payload = {};
    try {
      payload = await readJson(request);
      const result = await runAgent(payload);
      recordRuntimeRun({
        name: runNameFromPayload(payload, "非流式 Agent 任务"),
        agent: "NEXA Agent",
        trigger: "API 执行",
        status: "success",
        durationMs: performance.now() - startedAt,
        mode: result.mode,
        sources: result.sources?.length || 0,
        trace: result.toolTrace || [],
        usage: result.usage || null,
      });
      sendJson(response, 200, { ok: true, ...result });
    } catch (error) {
      console.error("[Agent]", error.message);
      if (CONFIG.apiKey) {
        const fallback = createDemoResponse("继续完成任务");
        recordRuntimeRun({
          name: runNameFromPayload(payload, "非流式 Agent 任务"),
          agent: "NEXA Agent",
          trigger: "API 执行",
          status: "success",
          durationMs: performance.now() - startedAt,
          mode: "demo-fallback",
          sources: fallback.sources?.length || 0,
          trace: fallback.toolTrace || [],
          usage: null,
        });
        sendJson(response, 200, {
          ok: true,
          ...fallback,
          mode: "demo-fallback",
          warning: error.message,
        });
      } else {
        recordRuntimeRun({
          name: runNameFromPayload(payload, "非流式 Agent 任务"),
          agent: "NEXA Agent",
          trigger: "API 执行",
          status: "failed",
          durationMs: performance.now() - startedAt,
          mode: "demo",
          trace: [{ name: "agent_error", label: "执行失败", detail: error.message, status: "error" }],
        });
        sendJson(response, 400, { ok: false, error: error.message });
      }
    }
    return true;
  }

  return false;
}

const STATIC_CACHE = new Map();

async function loadStaticAsset(filePath) {
  const fileStat = await stat(filePath);
  if (!fileStat.isFile()) throw new Error("Not a file");
  const cached = STATIC_CACHE.get(filePath);
  if (cached && cached.mtimeMs === fileStat.mtimeMs && cached.size === fileStat.size) return cached;

  const content = await readFile(filePath);
  const hash = createHash("sha256").update(content).digest("hex").slice(0, 20);
  const ext = extname(filePath).toLowerCase();
  const compressible = [".html", ".css", ".js", ".mjs", ".json", ".svg"].includes(ext);
  const record = {
    mtimeMs: fileStat.mtimeMs,
    size: fileStat.size,
    content,
    etag: `W/"${hash}"`,
    compressible,
    br: compressible && content.length > 1024 ? brotliCompressSync(content) : null,
    gzip: compressible && content.length > 1024 ? gzipSync(content) : null,
    contentType: MIME_TYPES[ext] || "application/octet-stream",
  };
  STATIC_CACHE.set(filePath, record);
  return record;
}

async function serveStatic(request, response, pathname) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    response.writeHead(400, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("400 - Bad Request");
    return;
  }

  const distRoot = resolve(ROOT, "dist");
  const distIndex = join(distRoot, "index.html");
  const hasDist = existsSync(distIndex);
  let filePath = "";
  let rel = "";

  if (hasDist) {
    if (decodedPath === "/" || decodedPath === "/index.html") {
      filePath = distIndex;
      rel = "index.html";
    } else {
      const candidate = resolve(distRoot, `.${decodedPath}`);
      if (!candidate.startsWith(distRoot)) {
        response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
        response.end("403 - Forbidden");
        return;
      }
      const candidateRel = candidate
        .slice(distRoot.length)
        .replace(/^[/\\]+/, "")
        .replace(/\\/g, "/");
      if (candidateRel.startsWith("assets/")) {
        filePath = candidate;
        rel = candidateRel;
      } else if (!extname(decodedPath)) {
        // SPA 回退：非静态资源路径统一返回 Vite 构建入口。
        filePath = distIndex;
        rel = "index.html";
      }
    }
  }

  if (!filePath) {
    response.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("403 - Forbidden");
    return;
  }

  try {
    const asset = await loadStaticAsset(filePath);
    const isHtml = rel === "index.html";
    const cacheControl = isHtml
      ? "no-cache"
      : rel.startsWith("assets/")
        ? "public, max-age=31536000, immutable"
        : "public, max-age=0, must-revalidate";
    const headers = {
      "Content-Type": asset.contentType,
      "Cache-Control": cacheControl,
      ETag: asset.etag,
      Vary: "Accept-Encoding",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "SAMEORIGIN",
    };

    const ifNoneMatch = String(request.headers["if-none-match"] || "");
    if (
      ifNoneMatch === "*" ||
      ifNoneMatch
        .split(",")
        .map((item) => item.trim())
        .includes(asset.etag)
    ) {
      response.writeHead(304, headers);
      response.end();
      return;
    }

    const acceptEncoding = String(request.headers["accept-encoding"] || "");
    let body = asset.content;
    let encoding = "";
    if (asset.compressible) {
      if (acceptEncoding.includes("br") && asset.br) {
        body = asset.br;
        encoding = "br";
      } else if (acceptEncoding.includes("gzip") && asset.gzip) {
        body = asset.gzip;
        encoding = "gzip";
      }
    }
    if (encoding) headers["Content-Encoding"] = encoding;
    headers["Content-Length"] = body.length;
    response.writeHead(200, headers);
    response.end(body);
  } catch {
    response.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
    response.end("404 - 页面不存在");
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", `http://${request.headers.host || "localhost"}`);

  if (url.pathname.startsWith("/api/")) {
    const handled = await handleApi(request, response, url.pathname);
    if (!handled) sendJson(response, 404, { ok: false, error: "API 不存在" });
    return;
  }

  await serveStatic(request, response, url.pathname);
});

const isMainModule = Boolean(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMainModule) {
  server.on("error", (error) => {
    if (error.code === "EADDRINUSE") {
      console.error(`\n  [启动失败] 端口 ${PORT} 已被占用。`);
      console.error(`  服务很可能已在运行——直接打开 http://localhost:${PORT} 即可。`);
      console.error(`  若想重启，请先结束占用端口的进程：`);
      console.error(`    Windows: netstat -ano | findstr :${PORT}  然后 taskkill /PID <PID> /F`);
      console.error(`  然后重新运行 npm run dev\n`);
      process.exit(0);
    }
    console.error("[启动失败]", error.message);
    process.exit(1);
  });

  server.listen(PORT, () => {
    const mode = CONFIG.apiKey ? `LLM · ${CONFIG.model}` : "本地演示模式";
    const retrieval =
      CONFIG.apiKey && CONFIG.embeddingModel
        ? "Embedding + BM25 + 本地向量混合检索"
        : "BM25 + TF-IDF + 本地向量混合检索";
    console.log(`\n  NEXA Agent Workspace`);
    console.log(`  http://localhost:${PORT}`);
    console.log(`  Runtime: ${mode} · ${retrieval}`);
    console.log(`  Stop: Ctrl+C\n`);
  });
}

export {
  server,
  handleApi,
  serveStatic,
  streamAgent,
  streamTeam,
  runAgent,
  evaluateRag,
  retrieveKnowledge,
  listKnowledge,
  ingestKnowledge,
  ingestKnowledgeFromUrl,
  deleteKnowledge,
  buildAgentEvidence,
  exportUserData,
  compareRagStrategies,
  listRuntimeRuns,
  recordRuntimeRun,
  planWorkflow,
  demoWorkflowPlan,
  executeTool,
  handleMcpRpc,
  invalidateEmbeddingCache,
  RAG_INDEX,
  KNOWLEDGE,
  RAG_EVAL_SET,
  CONFIG,
  EMBEDDING_CACHE,
  STATIC_CACHE,
};
