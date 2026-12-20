/**
 * NEXA MCP stdio server
 * ---------------------------------------------------------------------------
 * 一个可独立运行的真实 MCP Server，通过 stdin/stdout 交换换行分隔的
 * JSON-RPC 2.0 消息。父进程 server.mjs 会 spawn 本文件并完成 initialize、
 * tools/list、tools/call，而不是用进程内对象模拟 MCP 连接。
 */
import { existsSync, readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { buildRagIndex, fuseRetrievalResults, ragQuery, splitQueryIntoSubqueries } from "./ai-core.mjs";

const KNOWLEDGE_PATH = process.argv[2] || fileURLToPath(new URL("../data/mcp-knowledge.json", import.meta.url));
const PROTOCOL_VERSION = "2025-06-18";

const TOOLS = [
  {
    name: "kb_search",
    description: "检索 NEXA 企业知识库，返回带相关性分数和来源的证据块。",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "检索问题或关键词" },
        limit: { type: "integer", minimum: 1, maximum: 5 }
      },
      required: ["query"]
    }
  },
  {
    name: "kb_read",
    description: "按文档 ID 或标题读取完整知识文档。",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"]
    }
  },
  {
    name: "metrics_query",
    description: "读取产品或增长运营指标。",
    inputSchema: {
      type: "object",
      properties: { scope: { type: "string", enum: ["product", "growth"] } },
      required: ["scope"]
    }
  },
  {
    name: "funnel_compare",
    description: "比较产品与增长漏斗的核心转化阶段。",
    inputSchema: {
      type: "object",
      properties: { scope: { type: "string", enum: ["product", "growth"] } },
      required: []
    }
  }
];

const METRICS = {
  product: {
    activeTeams: 1286,
    activeTeamsChange: 12.4,
    activationRate: 61.8,
    activationChange: 3.2,
    weeklyRetention: 74.6,
    retentionChange: -1.1,
    topChannel: "产品内邀请",
    topChannelShare: 38.2
  },
  growth: {
    newUsers: 4820,
    newUsersChange: 8.7,
    activationRate: 58.3,
    activationChange: 2.6,
    inviteRate: 22.4,
    inviteChange: 4.1
  }
};

function loadKnowledge() {
  if (!existsSync(KNOWLEDGE_PATH)) return [];
  try {
    const parsed = JSON.parse(readFileSync(KNOWLEDGE_PATH, "utf8"));
    return Array.isArray(parsed) ? parsed.filter((item) => item?.id && item?.title && item?.content) : [];
  } catch {
    return [];
  }
}

function rpcResult(id, result) {
  return { jsonrpc: "2.0", id, result };
}

function rpcError(id, code, message) {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function executeTool(name, args = {}) {
  const knowledge = loadKnowledge();
  if (name === "kb_search") {
    const query = String(args.query || "");
    if (!query.trim()) return { ok: false, error: "query 不能为空" };
    const limit = Math.min(Math.max(Number(args.limit) || 3, 1), 5);
    const index = buildRagIndex(knowledge);
    const subQueries = splitQueryIntoSubqueries(query);
    const retrieval =
      subQueries.length > 1
        ? fuseRetrievalResults(
            subQueries.map((subQuery) => ragQuery(index, subQuery, { limit: Math.min(5, limit + 1) })),
            query,
            { limit }
          )
        : ragQuery(index, query, { limit });
    const results = retrieval.retrieved.map((item) => ({
      id: item.docId,
      chunk: item.id,
      title: item.title,
      type: item.type,
      score: item.score,
      coverage: item.coverage,
      mmrScore: item.mmrScore,
      content: item.content
    }));
    return {
      ok: true,
      query,
      count: results.length,
      results,
      engine: retrieval.retrievalMode,
      trace: retrieval.trace,
      context: retrieval.context,
      confidence: retrieval.confidence,
      mmrApplied: retrieval.mmrApplied,
      subQueries,
      fusion: "fusion" in retrieval ? retrieval.fusion : { method: "single-query", candidateQueries: 1 },
      transport: "stdio"
    };
  }

  if (name === "kb_read") {
    const id = String(args.id || "");
    const doc = knowledge.find((item) => item.id === id || item.title === id);
    return doc
      ? { ok: true, ...doc, detail: "已通过 MCP stdio 读取完整文档", transport: "stdio" }
      : { ok: false, error: `未找到文档：${id}` };
  }

  if (name === "metrics_query") {
    const scope = args.scope === "growth" ? "growth" : "product";
    return {
      ok: true,
      scope,
      period: "2026-11-08 至 2026-11-14",
      metrics: METRICS[scope],
      transport: "stdio"
    };
  }

  if (name === "funnel_compare") {
    const scope = args.scope === "growth" ? "growth" : "product";
    const source = METRICS[scope];
    return {
      ok: true,
      scope,
      funnel: {
        visit: 100,
        activation: source.activationRate,
        invitation: source.inviteRate ?? source.topChannelShare
      },
      transport: "stdio"
    };
  }

  return { ok: false, error: `未知工具：${name}` };
}

function listResources() {
  return [
    { uri: "kb://documents", name: "企业知识库", mimeType: "application/json" },
    { uri: "data://metrics/product", name: "产品指标", mimeType: "application/json" },
    { uri: "data://metrics/growth", name: "增长指标", mimeType: "application/json" }
  ];
}

function handleRequest(message) {
  const hasId = Object.prototype.hasOwnProperty.call(message || {}, "id");
  const id = hasId ? message.id : null;
  const method = String(message?.method || "");
  const params = message?.params && typeof message.params === "object" ? message.params : {};

  if (message?.jsonrpc !== "2.0" || !method) return hasId ? rpcError(id, -32600, "无效 JSON-RPC 请求") : null;
  if (!hasId) return null;

  try {
    if (method === "initialize") {
      return rpcResult(id, {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
          prompts: { listChanged: false },
          logging: {}
        },
        serverInfo: { name: "nexa-stdio-mcp", version: "1.0.0" },
        instructions: "使用 kb_search / kb_read 检索企业知识；工具由独立 stdio 进程执行。"
      });
    }
    if (method === "ping") return rpcResult(id, {});
    if (method === "tools/list") return rpcResult(id, { tools: TOOLS, nextCursor: null });
    if (method === "tools/call") {
      const name = String(params.name || "");
      const output = executeTool(name, params.arguments || {});
      return rpcResult(id, {
        content: [{ type: "text", text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
        isError: !output.ok
      });
    }
    if (method === "resources/list") return rpcResult(id, { resources: listResources(), nextCursor: null });
    if (method === "resources/read") {
      const uri = String(params.uri || "");
      let payload;
      if (uri === "kb://documents") {
        payload = loadKnowledge().map((doc) => ({ id: doc.id, title: doc.title, type: doc.type, updated: doc.updated }));
      } else if (uri.startsWith("data://metrics/")) {
        const scope = uri.endsWith("growth") ? "growth" : "product";
        payload = { scope, metrics: METRICS[scope] };
      } else {
        return rpcError(id, -32602, `资源不存在：${uri}`);
      }
      return rpcResult(id, {
        contents: [{ uri, mimeType: "application/json", text: JSON.stringify(payload, null, 2) }]
      });
    }
    if (method === "prompts/list") {
      return rpcResult(id, {
        prompts: [
          { name: "knowledge-answer", description: "先检索证据再回答企业知识问题" },
          { name: "weekly-report", description: "生成带指标与风险说明的运营周报" }
        ],
        nextCursor: null
      });
    }
    if (method === "prompts/get") {
      const name = String(params.name || "");
      const args = params.arguments && typeof params.arguments === "object" ? params.arguments : {};
      if (name === "weekly-report") {
        return rpcResult(id, {
          description: "运营周报模板",
          messages: [{ role: "user", content: { type: "text", text: `请生成${args.scope || "本周"}运营周报，必须包含指标、异常归因与下一步。` } }]
        });
      }
      if (name === "knowledge-answer") {
        return rpcResult(id, {
          description: "知识问答模板",
          messages: [{ role: "user", content: { type: "text", text: `先调用 kb_search 检索证据，再回答：${args.question || "请概述企业知识库"}` } }]
        });
      }
      return rpcError(id, -32602, `提示词不存在：${name}`);
    }
    return rpcError(id, -32601, `方法不存在：${method}`);
  } catch (error) {
    return rpcError(id, -32603, error?.message || "内部错误");
  }
}

const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
input.on("line", (line) => {
  if (!line.trim()) return;
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    process.stdout.write(JSON.stringify(rpcError(null, -32700, "JSON 解析失败")) + "\n");
    return;
  }
  const response = Array.isArray(message) ? message.map(handleRequest).filter(Boolean) : handleRequest(message);
  if (response) process.stdout.write(JSON.stringify(response) + "\n");
});
input.on("close", () => process.exit(0));
