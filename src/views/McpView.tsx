import { useEffect, useState } from "react";
import { callMcpRpc, getMcpManifest } from "../services/api";
import { useToastStore } from "../store/useToastStore";
import type { McpManifest } from "../types";
import { Icon } from "../components/Icon";
import { PageHeader } from "../components/PageHeader";

const DEFAULT_REQUEST = JSON.stringify(
  {
    serverId: "nexa-stdio-mcp",
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: { name: "kb_search", arguments: { query: "企业数据安全规范", limit: 2 } },
  },
  null,
  2,
);

const QUICK_METHODS: Array<{ label: string; payload: unknown }> = [
  {
    label: "initialize",
    payload: { serverId: "nexa-stdio-mcp", jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
  },
  {
    label: "tools/list",
    payload: { serverId: "nexa-stdio-mcp", jsonrpc: "2.0", id: 2, method: "tools/list", params: {} },
  },
  {
    label: "resources/list",
    payload: { serverId: "nexa-stdio-mcp", jsonrpc: "2.0", id: 3, method: "resources/list", params: {} },
  },
  {
    label: "prompts/list",
    payload: { serverId: "nexa-stdio-mcp", jsonrpc: "2.0", id: 4, method: "prompts/list", params: {} },
  },
  { label: "tools/call", payload: JSON.parse(DEFAULT_REQUEST) },
];

export function McpView() {
  const pushToast = useToastStore((state) => state.push);
  const [manifest, setManifest] = useState<McpManifest | null>(null);
  const [draft, setDraft] = useState(DEFAULT_REQUEST);
  const [response, setResponse] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    getMcpManifest()
      .then(setManifest)
      .catch(() => pushToast("MCP 清单读取失败", "请确认服务已启动", "warning"));
  }, [pushToast]);

  const sendRequest = async (payloadOverride?: unknown) => {
    let payload: unknown = payloadOverride;
    if (payload === undefined) {
      try {
        payload = JSON.parse(draft);
      } catch {
        pushToast("JSON 格式错误", "请检查请求体是否为合法 JSON", "warning");
        return;
      }
    }
    setBusy(true);
    try {
      const result = await callMcpRpc(payload);
      setResponse(result);
    } catch (error) {
      pushToast("MCP 请求失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setBusy(false);
    }
  };

  const servers = manifest?.servers ?? [];
  const resourceCount = servers.reduce((sum, server) => sum + server.resources.length, 0);

  return (
    <div className="view cap-view mcp-view">
      <PageHeader
        eyebrow="MODEL CONTEXT PROTOCOL"
        title="MCP 集成"
        subtitle={
          <>
            通过标准 <strong>MCP 协议</strong> 连接外部工具与数据源，让 Agent 能力可插拔、可复用。
          </>
        }
        actions={
          <span className={"engine-pill " + (manifest?.liveProbe?.verified ? "safe" : "")}>
            <Icon name={manifest?.liveProbe?.verified ? "circle-check" : "webhook"} size={15} />
            {manifest?.liveProbe?.verified
              ? `真实 stdio 已握手 · ${manifest.liveProbe.latencyMs}ms`
              : `Protocol ${manifest?.protocolVersion || "2025-06-18"}`}
          </span>
        }
      />

      <div className="mcp-summary-strip">
        <div>
          <span className="summary-icon mint">
            <Icon name="box" size={18} />
          </span>
          <span>
            <strong>{manifest?.serverCount ?? 4}</strong>
            <small>MCP 服务器</small>
          </span>
        </div>
        <div>
          <span className="summary-icon blue">
            <Icon name="plug" size={18} />
          </span>
          <span>
            <strong>{manifest?.toolCount ?? 7}</strong>
            <small>可执行工具</small>
          </span>
        </div>
        <div>
          <span className="summary-icon violet">
            <Icon name="database" size={18} />
          </span>
          <span>
            <strong>{resourceCount || 7}</strong>
            <small>资源端点</small>
          </span>
        </div>
        <div>
          <span className="summary-icon coral">
            <Icon name="activity" size={18} />
          </span>
          <span>
            <strong>JSON-RPC 2.0</strong>
            <small>协议版本</small>
          </span>
        </div>
      </div>

      <div className="mcp-arch">
        <div className="mcp-arch-node agent">
          <Icon name="brain" size={22} />
          <strong>NEXA Agent</strong>
          <small>工具调用方</small>
        </div>
        <span className="mcp-arch-link">
          <Icon name="arrow-right" size={18} />
        </span>
        <div className="mcp-arch-bus">
          <Icon name="webhook" size={22} />
          <strong>MCP Client</strong>
          <small>统一协议层</small>
        </div>
        <span className="mcp-arch-link">
          <Icon name="arrow-right" size={18} />
        </span>
        <div className="mcp-arch-node server">
          <Icon name="box" size={22} />
          <strong>MCP Servers</strong>
          <small>工具与资源</small>
        </div>
      </div>

      <div className="mcp-server-grid">
        {servers.map((server) => (
          <article className="mcp-server-card" key={server.id}>
            <div className="mcp-server-top">
              <span className="mcp-server-icon">
                <Icon name="box" size={18} />
              </span>
              <span className={"mcp-server-status " + server.status}>
                <i />
                {server.status === "connected" ? "已连接" : "待命"}
              </span>
            </div>
            <h3>{server.name}</h3>
            <p>{server.description}</p>
            <div className="mcp-server-meta">
              <span>
                <b>传输</b> {server.transport}
              </span>
              <span>
                <b>可用性</b> {server.live ? `真实握手 ${server.live.latencyMs}ms` : server.uptime}
              </span>
            </div>
            {server.live ? (
              <div className="mcp-live-proof">
                <Icon name="circle-check" size={13} />
                <span>
                  {server.live.serverInfo?.name || "MCP Server"} · {server.live.protocolVersion}
                </span>
              </div>
            ) : null}
            <div className="mcp-tools-label">工具清单（{server.tools.length}）</div>
            <div className="mcp-tools">
              {server.tools.map((tool) => (
                <div className="mcp-tool" key={tool.name}>
                  <Icon name="plug" size={15} />
                  <span>
                    <strong>{tool.name}</strong>
                    <small>{tool.description}</small>
                  </span>
                </div>
              ))}
            </div>
            <div className="mcp-resources">
              {server.resources.map((resource) => (
                <code key={resource}>{resource}</code>
              ))}
            </div>
          </article>
        ))}
      </div>

      <section className="panel mcp-console">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">LIVE JSON-RPC CONSOLE</span>
            <h2>协议控制台</h2>
          </div>
          <span className="trace-badge">POST /api/mcp/jsonrpc</span>
        </div>
        <p className="mcp-console-note">
          这里发送的每一个请求都由服务端按 MCP JSON-RPC 2.0 真实处理，可现场验证
          initialize、工具列举、资源读取与工具调用。
        </p>
        <div className="mcp-console-grid">
          <div className="mcp-console-input">
            <div className="mcp-quick-methods">
              {QUICK_METHODS.map((method) => (
                <button
                  key={method.label}
                  type="button"
                  className="mcp-method-chip"
                  onClick={() => {
                    setDraft(JSON.stringify(method.payload, null, 2));
                    void sendRequest(method.payload);
                  }}
                >
                  {method.label}
                </button>
              ))}
            </div>
            <label className="config-field">
              <span>JSON-RPC 请求体</span>
              <textarea
                rows={8}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                aria-label="JSON-RPC 请求体"
              />
            </label>
            <button
              className="primary-button"
              type="button"
              disabled={busy}
              onClick={() => void sendRequest()}
            >
              <Icon name={busy ? "loader-circle" : "send"} size={16} />
              {busy ? "请求中" : "发送协议请求"}
            </button>
          </div>
          <div className="mcp-console-output">
            <div className="mcp-output-head">
              <span>响应</span>
              <span>JSON-RPC 2.0</span>
            </div>
            <pre>
              {response ? JSON.stringify(response, null, 2) : "// 点击上方方法或发送请求，查看真实协议响应"}
            </pre>
          </div>
        </div>
      </section>
    </div>
  );
}
