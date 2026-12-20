/**
 * NEXA minimal MCP stdio client.
 * 只使用 Node.js 内置模块，负责启动真实 MCP Server 子进程并完成
 * JSON-RPC 2.0 握手、能力发现与工具调用。
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SERVER_PATH = fileURLToPath(new URL("./mcp-stdio-server.mjs", import.meta.url));
const KNOWLEDGE_PATH = fileURLToPath(new URL("../data/mcp-knowledge.json", import.meta.url));

function createSession(timeoutMs = 8000) {
  const args = [SERVER_PATH];
  if (existsSync(KNOWLEDGE_PATH)) args.push(KNOWLEDGE_PATH);
  const child = spawn(process.execPath, args, {
    stdio: ["pipe", "pipe", "pipe"],
    windowsHide: true
  });

  let nextId = 1;
  let buffer = "";
  let stderr = "";
  const pending = new Map();

  const rejectAll = (error) => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(error);
    }
    pending.clear();
  };

  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderr = (stderr + chunk).slice(-1000);
  });
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let lineEnd;
    while ((lineEnd = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, lineEnd).trim();
      buffer = buffer.slice(lineEnd + 1);
      if (!line) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(message, "id")) continue;
      const entry = pending.get(message.id);
      if (!entry) continue;
      clearTimeout(entry.timer);
      pending.delete(message.id);
      if (message.error) entry.reject(new Error(message.error.message || "MCP 请求失败"));
      else entry.resolve(message.result);
    }
  });
  child.on("error", (error) => rejectAll(new Error(`无法启动 MCP Server：${error.message}`)));
  child.on("exit", (code) => {
    if (pending.size) rejectAll(new Error(`MCP Server 提前退出（${code}）${stderr ? `：${stderr.trim()}` : ""}`));
  });

  const send = (payload) => {
    if (!child.stdin.writable) throw new Error("MCP Server 输入通道已关闭");
    child.stdin.write(JSON.stringify(payload) + "\n");
  };

  const request = (method, params = {}) => {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`MCP 请求超时：${method}`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        send({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  };

  const notify = (method, params = {}) => send({ jsonrpc: "2.0", method, params });
  const close = () => {
    try { child.stdin.end(); } catch { /* 已关闭 */ }
    try { child.kill(); } catch { /* 已退出 */ }
  };
  return { request, notify, close };
}

export async function probeStdioMcp(options = {}) {
  const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  const session = createSession(Number(options.timeoutMs) || 8000);
  try {
    const initialized = await session.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "nexa-agent-workspace", version: "1.0.0" }
    });
    session.notify("notifications/initialized");
    const listed = await session.request("tools/list");
    let sample = null;
    if (options.sample !== false) {
      try {
        sample = await session.request("tools/call", {
          name: "kb_search",
          arguments: { query: "企业数据安全规范", limit: 2 }
        });
      } catch (error) {
        sample = { isError: true, error: error.message };
      }
    }
    const elapsed = (typeof performance !== "undefined" ? performance.now() : Date.now()) - startedAt;
    return {
      ok: true,
      transport: "stdio",
      protocolVersion: initialized?.protocolVersion || "",
      serverInfo: initialized?.serverInfo || {},
      capabilities: initialized?.capabilities || {},
      tools: Array.isArray(listed?.tools) ? listed.tools : [],
      sample,
      latencyMs: Math.round(elapsed),
      verifiedAt: new Date().toISOString()
    };
  } finally {
    session.close();
  }
}

export async function callStdioMcpTool(name, args = {}, options = {}) {
  const session = createSession(Number(options.timeoutMs) || 8000);
  try {
    await session.request("initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
      clientInfo: { name: "nexa-agent-workspace", version: "1.0.0" }
    });
    session.notify("notifications/initialized");
    return await session.request("tools/call", {
      name: String(name || ""),
      arguments: args && typeof args === "object" ? args : {}
    });
  } finally {
    session.close();
  }
}

export async function callStdioMcpToolRaw(name, args = {}, options = {}) {
  const response = await callStdioMcpTool(name, args, options);
  if (response?.structuredContent) return response.structuredContent;
  const text = Array.isArray(response?.content)
    ? response.content.map((item) => item?.text || "").join("\n")
    : "";
  try {
    return JSON.parse(text);
  } catch {
    return { ok: !response?.isError, content: text };
  }
}

export async function requestStdioMcp(request, options = {}) {
  const session = createSession(Number(options.timeoutMs) || 8000);
  const id = request && Object.prototype.hasOwnProperty.call(request, "id") ? request.id : 1;
  const method = String(request?.method || "");
  const params = request?.params && typeof request.params === "object" ? request.params : {};
  try {
    if (method !== "initialize") {
      await session.request("initialize", {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "nexa-agent-workspace", version: "1.0.0" }
      });
      session.notify("notifications/initialized");
    }
    const result = await session.request(method, params);
    if (method === "initialize") session.notify("notifications/initialized");
    return { jsonrpc: "2.0", id, result };
  } finally {
    session.close();
  }
}
