import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from "react";
import {
  deleteKnowledge,
  exportUserData,
  ingestKnowledge,
  ingestKnowledgeUrl,
  listKnowledge,
} from "../services/api";
import { useToastStore } from "../store/useToastStore";
import type { KnowledgeDoc } from "../types";
import { Icon } from "../components/Icon";
import { MetricCard } from "../components/MetricCard";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";

function docIcon(type: string): string {
  if (type.includes("制度") || type.includes("规范")) return "shield-check";
  if (type.includes("市场") || type.includes("情报")) return "globe";
  if (type.includes("客户") || type.includes("洞察")) return "users";
  if (type.includes("技术") || type.includes("API")) return "code";
  if (type.includes("商业")) return "trending-up";
  return "file-text";
}

export function KnowledgeView() {
  const pushToast = useToastStore((state) => state.push);
  const [docs, setDocs] = useState<KnowledgeDoc[]>([]);
  const [totalChunks, setTotalChunks] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("全部");
  const [selectedId, setSelectedId] = useState("");
  const [importing, setImporting] = useState(false);
  const [title, setTitle] = useState("");
  const [type, setType] = useState("用户文档");
  const [content, setContent] = useState("");
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [urlImporting, setUrlImporting] = useState(false);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await listKnowledge();
      setDocs(data.documents);
      setTotalChunks(data.chunkCount);
      setSelectedId((current) => {
        if (current && data.documents.some((doc) => doc.id === current)) return current;
        return data.documents[0]?.id ?? "";
      });
    } catch (error) {
      pushToast("知识库读取失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setLoading(false);
    }
  }, [pushToast]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const types = useMemo(() => ["全部", ...Array.from(new Set(docs.map((doc) => doc.type)))], [docs]);
  const visibleDocs = docs.filter((doc) => {
    const text = (doc.title + " " + doc.content + " " + doc.type).toLowerCase();
    const matchesSearch = !search.trim() || text.includes(search.trim().toLowerCase());
    const matchesType = typeFilter === "全部" || doc.type === typeFilter;
    return matchesSearch && matchesType;
  });
  const selectedDoc = docs.find((doc) => doc.id === selectedId) ?? visibleDocs[0] ?? docs[0];

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      pushToast("文件过大", "单文件建议小于 512KB，可拆分后导入", "warning");
      return;
    }
    const text = await file.text();
    setTitle(file.name.replace(/\.[^.]+$/, ""));
    const extension = file.name.split(".").pop()?.toLowerCase();
    setType(extension === "csv" ? "结构化数据" : extension === "json" ? "结构化数据" : "用户文档");
    setContent(text.slice(0, 100000));
    pushToast(
      "文件已读取",
      file.name + " · " + Math.round(file.size / 1024) + " KB，可编辑后导入",
      "neutral",
    );
    event.target.value = "";
  };

  const submitImport = async () => {
    if (!title.trim() || content.trim().length < 10) {
      pushToast("请补全文档", "需要标题和至少 10 个字符的正文", "warning");
      return;
    }
    setImporting(true);
    try {
      const result = await ingestKnowledge({
        title: title.trim(),
        type: type.trim() || "用户文档",
        content: content.trim(),
      });
      await refresh();
      setSelectedId(result.document.id);
      setTitle("");
      setType("用户文档");
      setContent("");
      pushToast(
        result.duplicate ? "文档已存在" : "文档导入成功",
        result.duplicate
          ? "相同标题与内容已存在，未重复写入"
          : "已实时重建索引，共 " +
              result.documentsCount +
              " 篇 / " +
              result.chunks +
              " 个分块" +
              (result.persisted ? " · 已持久化" : " · 仅内存态"),
        result.duplicate ? "neutral" : "success",
      );
    } catch (error) {
      pushToast("导入失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setImporting(false);
    }
  };

  const submitUrlImport = async () => {
    const url = sourceUrl.trim();
    if (!url) {
      pushToast("请输入网页链接", "仅支持公网 http / https 地址", "warning");
      return;
    }
    setUrlImporting(true);
    try {
      const result = await ingestKnowledgeUrl(url);
      await refresh();
      setSelectedId(result.document.id);
      setSourceUrl("");
      pushToast(
        result.duplicate ? "网页内容已存在" : "网页导入成功",
        result.duplicate
          ? "相同标题与正文已存在，未重复写入"
          : `已抽取《${result.document.title}》正文 · ${result.documentsCount} 篇 / ${result.chunks} 个分块`,
        result.duplicate ? "neutral" : "success",
      );
    } catch (error) {
      pushToast("网页导入失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setUrlImporting(false);
    }
  };

  const downloadExport = async () => {
    setExporting(true);
    try {
      const payload = await exportUserData();
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `nexa-privacy-export-${payload.exportedAt.slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      pushToast(
        "数据导出完成",
        `已导出 ${payload.documents.length} 篇用户文档、${payload.runs.length} 条运行记录与审计轨迹（不含 API Key）`,
        "success",
      );
    } catch (error) {
      pushToast("导出失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setExporting(false);
    }
  };

  const confirmDeleteSelected = async () => {
    if (!selectedDoc || selectedDoc.source !== "user") return;
    setDeleting(true);
    try {
      const result = await deleteKnowledge(selectedDoc.id);
      setConfirmDeleteId("");
      await refresh();
      pushToast(
        "用户文档已删除",
        `《${result.title}》已从知识库移除并重建索引，共剩 ${result.documentsCount} 篇 / ${result.chunks} 个分块`,
        "neutral",
      );
    } catch (error) {
      pushToast("删除失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setDeleting(false);
    }
  };

  const userDocs = docs.filter((doc) => doc.source === "user").length;

  return (
    <div className="view knowledge-view">
      <PageHeader
        eyebrow="ENTERPRISE KNOWLEDGE"
        title="知识库"
        subtitle="导入真实文档后实时重建混合 RAG 索引，每条回答都可追溯到原文。"
        actions={
          <>
            <button
              className="secondary-button"
              type="button"
              data-action="export-user-data"
              disabled={exporting}
              onClick={() => void downloadExport()}
            >
              <Icon name={exporting ? "loader-circle" : "download"} size={16} /> 导出我的数据
            </button>
            <label className="primary-button upload-button">
              <Icon name="upload" size={16} /> 选择文本文件导入
              <input
                id="knowledgeFile"
                type="file"
                accept=".txt,.md,.csv,.json"
                hidden
                onChange={(event) => void handleFile(event)}
              />
            </label>
          </>
        }
      />

      <div className="knowledge-stats">
        <div>
          <span className="knowledge-stat-icon mint">
            <Icon name="book-open" size={18} />
          </span>
          <span>
            <small>知识文档</small>
            <strong>{docs.length || "—"}</strong>
          </span>
          <em>{userDocs} 篇用户文档</em>
        </div>
        <div>
          <span className="knowledge-stat-icon blue">
            <Icon name="layers" size={18} />
          </span>
          <span>
            <small>知识分块</small>
            <strong>{totalChunks || "—"}</strong>
          </span>
          <em>实时重建索引</em>
        </div>
        <div>
          <span className="knowledge-stat-icon violet">
            <Icon name="database" size={18} />
          </span>
          <span>
            <small>检索模式</small>
            <strong>RRF + MMR</strong>
          </span>
          <em>本地向量 + 可接入 Embedding</em>
        </div>
        <div>
          <span className="knowledge-stat-icon coral">
            <Icon name="target" size={18} />
          </span>
          <span>
            <small>离线评测</small>
            <strong>65 题</strong>
          </span>
          <em>四类分层 · 含 7 个拒答负样本</em>
        </div>
      </div>

      <div className="knowledge-layout">
        <section className="panel knowledge-list-panel">
          <div className="knowledge-toolbar">
            <div className="knowledge-search">
              <Icon name="search" size={16} />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="搜索知识标题、类型或正文"
                aria-label="搜索知识文档"
              />
            </div>
          </div>
          <div className="doc-type-tabs">
            {types.map((item) => (
              <button
                key={item}
                type="button"
                className={typeFilter === item ? "active" : ""}
                onClick={() => setTypeFilter(item)}
              >
                {item}
              </button>
            ))}
          </div>
          <div className="doc-list">
            {visibleDocs.map((doc) => (
              <button
                key={doc.id}
                type="button"
                className={"doc-row" + (selectedDoc?.id === doc.id ? " active" : "")}
                onClick={() => setSelectedId(doc.id)}
              >
                <span className="doc-type-icon">
                  <Icon name={docIcon(doc.type)} size={18} />
                </span>
                <span className="doc-copy">
                  <span className="doc-name-row">
                    <strong>{doc.title}</strong>
                    <i>{doc.type}</i>
                  </span>
                  <small>{doc.content.slice(0, 80)}…</small>
                  <span className="doc-meta">
                    <span>{doc.updated || "—"}</span>
                    <span>{doc.chunks} 个分块</span>
                    <span>{doc.source === "user" ? "用户导入" : "内置知识"}</span>
                  </span>
                </span>
                <span className="doc-arrow">
                  <Icon name="chevron-right" size={16} />
                </span>
              </button>
            ))}
            {!visibleDocs.length && !loading ? (
              <div className="empty-state">
                <Icon name="search" size={24} />
                <strong>没有找到匹配文档</strong>
                <p>尝试更换关键词或文档类型。</p>
              </div>
            ) : null}
          </div>
          <div className="doc-list-footer">
            <span>
              显示 {visibleDocs.length} / {docs.length} 篇文档
            </span>
            <button className="text-button" type="button" onClick={() => void refresh()}>
              <Icon name="refresh" size={14} /> 刷新
            </button>
          </div>
        </section>

        <aside className="panel doc-detail-panel">
          <div className="knowledge-import-form">
            <div className="panel-heading">
              <div>
                <span className="section-kicker">IMPORT & INGEST</span>
                <h2>导入真实文档</h2>
              </div>
              <StatusBadge label="实时重建索引" tone="ready" />
            </div>
            <p className="import-note">
              支持粘贴文本、上传 Markdown / TXT / CSV / JSON
              文本文件，或粘贴公网网页链接自动抽取正文；导入后会写入服务端用户知识库并立即重建 RAG 索引。
            </p>
            <div className="url-import-row">
              <label className="config-field">
                <span>从网页链接导入（自动拒绝内网与保留地址）</span>
                <input
                  type="url"
                  value={sourceUrl}
                  onChange={(event) => setSourceUrl(event.target.value)}
                  placeholder="https://example.com/industry-guide"
                />
              </label>
              <button
                className="secondary-button"
                type="button"
                disabled={urlImporting}
                onClick={() => void submitUrlImport()}
              >
                <Icon name={urlImporting ? "loader-circle" : "globe"} size={15} />
                {urlImporting ? "抓取正文中…" : "抓取并导入"}
              </button>
            </div>
            <div className="import-grid">
              <label className="config-field">
                <span>文档标题</span>
                <input
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="例如：2026 教务管理制度"
                />
              </label>
              <label className="config-field">
                <span>文档类型</span>
                <input
                  value={type}
                  onChange={(event) => setType(event.target.value)}
                  placeholder="制度规范 / 操作指南"
                />
              </label>
            </div>
            <label className="config-field">
              <span>文档正文（至少 10 个字符）</span>
              <textarea
                rows={5}
                value={content}
                onChange={(event) => setContent(event.target.value)}
                placeholder="粘贴真实业务流程、制度条款、产品说明或 FAQ…"
              />
            </label>
            <div className="import-actions">
              <span className="trace-badge">{content.length} / 100000 字符</span>
              <button
                className="primary-button"
                type="button"
                data-action="ingest-knowledge"
                disabled={importing}
                onClick={() => void submitImport()}
              >
                <Icon name={importing ? "loader-circle" : "upload"} size={16} />
                {importing ? "导入并重建索引…" : "导入并重建索引"}
              </button>
            </div>
          </div>

          {selectedDoc ? (
            <>
              <div className="doc-detail-head">
                <div className="doc-breadcrumb">
                  <span>知识库</span>
                  <Icon name="chevron-right" size={12} />
                  <span>{selectedDoc.type}</span>
                </div>
                <div className="doc-detail-actions">
                  <StatusBadge
                    label={selectedDoc.source === "user" ? "用户导入" : "内置知识"}
                    tone={selectedDoc.source === "user" ? "running" : "ready"}
                  />
                  {selectedDoc.source === "user" ? (
                    <button
                      className="text-button danger"
                      type="button"
                      data-action="request-delete-knowledge"
                      onClick={() => setConfirmDeleteId(selectedDoc.id)}
                    >
                      <Icon name="trash" size={14} /> 删除此文档
                    </button>
                  ) : null}
                </div>
              </div>
              {selectedDoc.source === "user" && confirmDeleteId === selectedDoc.id ? (
                <div className="doc-delete-confirm" role="alertdialog" aria-label="确认删除用户文档">
                  <div>
                    <strong>确认删除《{selectedDoc.title}》？</strong>
                    <span>
                      删除后将立即重建 RAG 索引，并同步移除 MCP 知识快照；该操作可从导出的数据备份中恢复。
                    </span>
                  </div>
                  <div className="doc-delete-actions">
                    <button
                      className="secondary-button"
                      type="button"
                      onClick={() => setConfirmDeleteId("")}
                      disabled={deleting}
                    >
                      取消
                    </button>
                    <button
                      className="primary-button danger-button"
                      type="button"
                      data-action="confirm-delete-knowledge"
                      onClick={() => void confirmDeleteSelected()}
                      disabled={deleting}
                    >
                      <Icon name={deleting ? "loader-circle" : "trash"} size={15} />
                      {deleting ? "删除并重建索引…" : "确认删除"}
                    </button>
                  </div>
                </div>
              ) : null}
              <div className="doc-detail-title">
                <span className="doc-detail-icon">
                  <Icon name={docIcon(selectedDoc.type)} size={22} />
                </span>
                <h2>{selectedDoc.title}</h2>
                <p>{selectedDoc.content.slice(0, 140)}…</p>
              </div>
              <div className="doc-detail-meta">
                <span>
                  <small>更新时间</small>
                  <strong>{selectedDoc.updated || "—"}</strong>
                </span>
                <span>
                  <small>知识分块</small>
                  <strong>{selectedDoc.chunks}</strong>
                </span>
                <span>
                  <small>文档类型</small>
                  <strong>{selectedDoc.type}</strong>
                </span>
                <span>
                  <small>来源</small>
                  <strong>{selectedDoc.source === "user" ? "用户导入" : "内置知识"}</strong>
                </span>
              </div>
              <div className="doc-preview">
                <div className="doc-preview-head">
                  <span>内容预览</span>
                  <span className="vector-badge">
                    <i /> 已完成混合索引
                  </span>
                </div>
                <div className="doc-preview-body">
                  <p>{selectedDoc.content}</p>
                </div>
              </div>
            </>
          ) : (
            <div className="cap-empty">
              <Icon name="book-open" size={24} />
              <p>选择左侧文档查看内容，或导入一份新文档。</p>
            </div>
          )}
        </aside>
      </div>

      <div className="value-metric-strip">
        <MetricCard
          label="文档总数"
          value={docs.length}
          hint="内置 + 用户导入"
          icon="book-open"
          tone="mint"
        />
        <MetricCard label="索引分块" value={totalChunks} hint="自动重建" icon="layers" tone="blue" />
        <MetricCard label="用户文档" value={userDocs} hint="本地 JSON 持久化" icon="upload" tone="violet" />
        <MetricCard label="支持格式" value="MD/TXT" hint="CSV / JSON 文本" icon="file-text" tone="amber" />
      </div>
    </div>
  );
}
