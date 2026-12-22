import { useCallback, useEffect, useState } from "react";
import { compareRag, evaluateRag, queryRag } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import { useToastStore } from "../store/useToastStore";
import type { RagCompareResult, RagEvaluation, RagQueryResult } from "../types";
import { Icon } from "../components/Icon";
import { MetricCard } from "../components/MetricCard";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";

const SAMPLE_QUERIES = [
  "留存下降原因？",
  "企业数据安全规范",
  "竞品差异机会在哪？",
  "Q4 北极星指标是什么？",
  "运营周报发布前需要检查哪些质量项？",
];

function scoreTone(score: number): string {
  if (score >= 0.6) return "high";
  if (score >= 0.3) return "mid";
  return "low";
}

function confidenceLabel(level?: string): string {
  if (level === "high") return "高可信";
  if (level === "medium") return "需核验";
  return "建议拒答";
}

function confidenceIcon(level?: string): string {
  if (level === "high") return "shield-check";
  if (level === "medium") return "circle-alert";
  return "circle-alert";
}

function percent(value?: number): string {
  return Math.round((Number(value) || 0) * 100) + "%";
}

export function RagLabView() {
  const health = useAppStore((state) => state.health);
  const pushToast = useToastStore((state) => state.push);
  const [query, setQuery] = useState("留存下降原因？如何提升新团队激活？");
  const [result, setResult] = useState<RagQueryResult | null>(null);
  const [evalData, setEvalData] = useState<RagEvaluation | null>(null);
  const [loading, setLoading] = useState(false);
  const [evalLoading, setEvalLoading] = useState(true);
  const [comparison, setComparison] = useState<RagCompareResult | null>(null);
  const [compareLoading, setCompareLoading] = useState(false);

  const runSearch = useCallback(
    async (nextQuery?: string) => {
      const text = (nextQuery ?? query).trim();
      if (!text) return;
      if (nextQuery) setQuery(nextQuery);
      setLoading(true);
      setCompareLoading(true);
      try {
        const [data, compared] = await Promise.all([queryRag(text, 4), compareRag(text, 4)]);
        setResult(data);
        setComparison(compared);
      } catch (error) {
        pushToast("检索失败", error instanceof Error ? error.message : "未知错误", "warning");
      } finally {
        setLoading(false);
        setCompareLoading(false);
      }
    },
    [pushToast, query],
  );

  useEffect(() => {
    let alive = true;
    evaluateRag()
      .then((data) => {
        if (alive) setEvalData(data);
      })
      .catch(() => {
        // Evaluation panel remains in loading state; manual search still works.
      })
      .finally(() => {
        if (alive) setEvalLoading(false);
      });
    void runSearch();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="view cap-view raglab-view">
      <PageHeader
        eyebrow="RETRIEVAL AUGMENTED GENERATION"
        title="RAG 实验室"
        subtitle={
          <>
            观察企业知识如何经过 <strong>分块 → 混合向量化 → 多策略召回 → MMR 重排 → 置信度校准</strong>{" "}
            转化为可信证据。
          </>
        }
        actions={
          <span className="engine-pill">
            <Icon name="database" size={15} /> Hybrid + MMR · 多查询 RRF · 可量化对比
          </span>
        }
      />

      <div className="cap-hero-grid">
        <section className="panel rag-query-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">QUERY INPUT</span>
              <h2>检索问题</h2>
            </div>
            <span className="index-chip">
              <Icon name="layers" size={16} />
            </span>
          </div>
          <div className="rag-query-box">
            <textarea
              rows={3}
              aria-label="检索问题"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <div className="rag-query-actions">
              <span className="rag-hint">支持 BM25、TF-IDF、本地字符向量与可选 Embedding 融合检索</span>
              <button
                className={"primary-button" + (loading ? " is-loading" : "")}
                type="button"
                disabled={loading}
                onClick={() => void runSearch()}
              >
                <Icon name={loading ? "loader-circle" : "search"} size={16} />
                {loading ? "检索中" : "执行混合检索"}
              </button>
            </div>
          </div>
          <div className="rag-sample-queries">
            {SAMPLE_QUERIES.map((sample) => (
              <button key={sample} type="button" onClick={() => void runSearch(sample)}>
                {sample}
              </button>
            ))}
          </div>
        </section>

        <section className="panel rag-index-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">INDEX STATUS</span>
              <h2>索引概览</h2>
            </div>
            <StatusBadge
              label={evalData?.embeddingActive ? "Embedding 融合" : "本地向量混合"}
              tone={evalData?.embeddingActive ? "ready" : "running"}
            />
          </div>
          <div className="rag-index-stats">
            <span>
              <small>文档数</small>
              <strong>{evalData?.documentCount ?? health?.ragDocuments ?? 26}</strong>
            </span>
            <span>
              <small>文本块</small>
              <strong>{result?.indexChunks ?? evalData?.chunkCount ?? health?.ragChunks ?? 47}</strong>
            </span>
            <span>
              <small>评测问题</small>
              <strong>{evalData?.queries ?? "—"}</strong>
            </span>
            <span>
              <small>检索引擎</small>
              <strong>{evalData?.embeddingActive ? "Embedding+混合" : "BM25+TFIDF+本地向量"}</strong>
            </span>
          </div>
          <div className="rag-pipeline">
            <span className="pipeline-step">
              <i>1</i>分块
            </span>
            <span className="pipeline-line" />
            <span className="pipeline-step">
              <i>2</i>混合向量
            </span>
            <span className="pipeline-line" />
            <span className="pipeline-step">
              <i>3</i>召回
            </span>
            <span className="pipeline-line" />
            <span className="pipeline-step">
              <i>4</i>重排
            </span>
          </div>
          <p className="rag-index-note">
            默认使用本地 BM25 + TF-IDF + 192 维字符 n-gram 向量混合检索，零外部依赖可离线复现；配置 Embedding
            模型后自动融合语义向量，失败时回退本地引擎。检索结果同时执行跨文档数值口径冲突检测。
          </p>
        </section>
      </div>

      <div className="panel rag-compare-panel">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">RETRIEVAL ABLATION</span>
            <h2>同一问题 · 多策略现场对比</h2>
          </div>
          <span className="trace-badge">
            {comparison
              ? `${comparison.recommendation.label} 推荐 · ${comparison.embeddingActive ? "语义融合" : "本地可复现"}`
              : compareLoading
                ? "正在运行消融对比…"
                : "等待检索"}
          </span>
        </div>
        {comparison ? (
          <>
            <div className="rag-compare-grid">
              {comparison.strategies.map((strategy) => (
                <article
                  className={
                    "rag-strategy-card" +
                    (strategy.id === comparison.recommendation.strategy ? " recommended" : "")
                  }
                  key={strategy.id}
                >
                  <div className="rag-strategy-head">
                    <strong>{strategy.label}</strong>
                    <span>{strategy.latencyMs.toFixed(2)}ms</span>
                  </div>
                  <p>{strategy.description}</p>
                  <div className="rag-strategy-top">
                    <span>Top1 相关度</span>
                    <b>{percent(strategy.topScore)}</b>
                  </div>
                  <div className="rag-strategy-doc">{strategy.retrieved[0]?.title ?? "未召回证据"}</div>
                  <div className="rag-strategy-meta">
                    <span>独立文档 {strategy.uniqueDocuments}</span>
                    <span>{confidenceLabel(strategy.confidence?.level)}</span>
                  </div>
                </article>
              ))}
            </div>
            <p className="rag-index-note">
              {comparison.recommendation.reason}。该对比在浏览器现场实时计算，不同策略的
              Top1、耗时与文档多样性均可复核。
            </p>
          </>
        ) : (
          <div className="cap-empty compact">
            <Icon name={compareLoading ? "loader-circle" : "layers"} size={24} />
            <p>
              {compareLoading ? "正在对比 BM25 / TF-IDF / Hybrid / MMR…" : "输入问题后查看策略消融对比。"}
            </p>
          </div>
        )}
      </div>

      <div className="rag-eval-panel panel">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">OFFLINE EVALUATION</span>
            <h2>检索质量离线评测</h2>
          </div>
          <span className="trace-badge">
            {evalData
              ? `${evalData.queries} 道评测题 · ${evalData.latencyMs}ms · ${evalData.embeddingActive ? "Embedding 融合" : "本地混合"}`
              : "评测中"}
          </span>
        </div>
        {evalData ? (
          <>
            <div className="rag-eval-metrics">
              <div>
                <strong>{Math.round(evalData.metrics.hitRate * 100)}%</strong>
                <small>Hit@5</small>
              </div>
              <div>
                <strong>{Math.round(evalData.metrics.hitRateAt3 * 100)}%</strong>
                <small>Hit@3</small>
              </div>
              <div>
                <strong>{evalData.metrics.mrr.toFixed(2)}</strong>
                <small>MRR@5</small>
              </div>
              <div>
                <strong>{Math.round(evalData.metrics.recallAt5 * 100)}%</strong>
                <small>Recall@5</small>
              </div>
              <div>
                <strong>{evalData.metrics.ndcgAt5.toFixed(2)}</strong>
                <small>nDCG@5</small>
              </div>
              <div>
                <strong>{Math.round((evalData.metrics.abstentionRate ?? 0) * 100)}%</strong>
                <small>拒答准确率</small>
              </div>
            </div>
            {evalData.strategies?.length ? (
              <div className="rag-benchmark-grid">
                {evalData.strategies.map((strategy) => (
                  <div key={strategy.id}>
                    <span>{strategy.label}</span>
                    <strong>{percent(strategy.hitRate)}</strong>
                    <small>
                      Hit@5 · MRR {strategy.mrr.toFixed(2)} · 多样性 {percent(strategy.uniqueDocRate)} ·{" "}
                      {strategy.latencyMs}ms
                    </small>
                  </div>
                ))}
              </div>
            ) : null}
            {evalData.categories && Object.keys(evalData.categories).length ? (
              <div className="rag-category-row">
                {Object.entries(evalData.categories).map(([key, category]) => (
                  <span className={"rag-category-chip " + key} key={key}>
                    <b>{category.label}</b> {category.queries} 题 ·{" "}
                    {key === "unanswerable"
                      ? `拒答 ${Math.round(category.abstentionRate * 100)}%`
                      : `Hit@5 ${Math.round(category.hitRate * 100)}%`}
                  </span>
                ))}
              </div>
            ) : null}
            <div className="rag-eval-table-wrap">
              <table className="rag-eval-table">
                <thead>
                  <tr>
                    <th>标注问题</th>
                    <th>期望文档</th>
                    <th>首位命中</th>
                    <th>nDCG</th>
                    <th>结果</th>
                  </tr>
                </thead>
                <tbody>
                  {evalData.rows.map((row) => (
                    <tr key={row.query}>
                      <td>{row.query}</td>
                      <td>
                        <code>{row.unanswerable ? "应拒答（负样本）" : row.expected.join("、")}</code>
                      </td>
                      <td>
                        {row.unanswerable
                          ? row.abstained
                            ? "正确拒答"
                            : "未拒答"
                          : row.firstRank >= 0
                            ? "第 " + (row.firstRank + 1) + " 位"
                            : "未命中"}
                      </td>
                      <td>{row.ndcg.toFixed(2)}</td>
                      <td>
                        <span className={"eval-result " + (row.hit ? "pass" : "fail")}>
                          {row.hit ? "通过" : "未通过"}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="rag-index-note">
              {evalData.queries} 道评测题由 {evalData.answerableQueries ?? 0} 个可回答业务问题和{" "}
              {evalData.unanswerableQueries ?? 0}{" "}
              个应拒答负样本组成，覆盖单跳事实、多文档综合、同义改写与应拒答四类； Hit@5 / nDCG
              在可回答题上计算，拒答准确率单独统计。
            </p>
          </>
        ) : (
          <div className="cap-empty">
            <Icon name={evalLoading ? "loader-circle" : "circle-alert"} size={24} />
            <p>{evalLoading ? "正在运行离线评测集…" : "评测接口暂不可用，不影响手动检索。"}</p>
          </div>
        )}
      </div>

      <div className="rag-trace-panel panel">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">RETRIEVAL TRACE</span>
            <h2>检索链路追踪</h2>
          </div>
          <span className="trace-badge">
            {result?.trace?.length ? result.trace.length + " 个阶段" : "等待检索"}
          </span>
        </div>
        {result?.trace?.length ? (
          <div className="rag-trace-flow">
            {result.trace.map((step, index) => (
              <div className="trace-node" key={step.step}>
                <span className="trace-node-index">{String(index + 1).padStart(2, "0")}</span>
                <strong>{step.label}</strong>
                <small>{step.detail}</small>
              </div>
            ))}
          </div>
        ) : (
          <div className="cap-empty">
            <Icon name="workflow" size={24} />
            <p>输入问题并执行检索，查看每一步的检索轨迹。</p>
          </div>
        )}
      </div>

      <div className="rag-results-panel panel">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">EVIDENCE CHUNKS</span>
            <h2>召回证据与相关性分数</h2>
          </div>
          {result ? <span className="trace-badge">命中 {result.retrieved.length} 块</span> : null}
        </div>
        {result?.confidence ? (
          <div className={"rag-confidence-banner " + result.confidence.level}>
            <Icon name={confidenceIcon(result.confidence.level)} size={20} />
            <div>
              <strong>检索置信度：{confidenceLabel(result.confidence.level)}</strong>
              <span>{result.confidence.reason}</span>
            </div>
            <div className="rag-confidence-facts">
              <span>Top1 {percent(result.confidence.score)}</span>
              <span>覆盖 {percent(result.confidence.coverage)}</span>
              {result.mmrApplied ? <span>MMR 多样性重排</span> : null}
              {result.subQueries && result.subQueries.length > 1 ? (
                <span>多查询 RRF ×{result.subQueries.length}</span>
              ) : null}
            </div>
          </div>
        ) : null}
        {result?.subQueries && result.subQueries.length > 1 ? (
          <div className="rag-subqueries">
            <span>子查询</span>
            {result.subQueries.map((item) => (
              <code key={item}>{item}</code>
            ))}
          </div>
        ) : null}
        {result?.conflicts?.length ? (
          <div className="rag-conflict-box" role="status">
            <div className="rag-conflict-head">
              <Icon name="triangle-alert" size={16} />
              <strong>疑似知识口径冲突（{result.conflicts.length}）</strong>
              <span>检查 {result.conflictSummary?.checkedChunks ?? "—"} 个证据块 · 需人工确认版本或口径</span>
            </div>
            {result.conflicts.map((conflict, index) => (
              <div className="rag-conflict-item" key={conflict.metric + index}>
                <span className="rag-conflict-metric">
                  {conflict.metric} · 单位 {conflict.unit}
                </span>
                <div className="rag-conflict-values">
                  {conflict.values.map((item) => (
                    <span key={item.docId + item.value}>
                      <b>
                        {item.value}
                        {conflict.unit}
                      </b>
                      <small>{item.title}</small>
                    </span>
                  ))}
                </div>
                <p>{conflict.note}</p>
              </div>
            ))}
          </div>
        ) : null}
        {result?.retrieved?.length ? (
          <div className="rag-results">
            {result.retrieved.map((item) => (
              <article className={"rag-result-card tone-" + scoreTone(item.score)} key={item.id}>
                <div className="rag-result-top">
                  <span className="rag-rank">#{item.rank}</span>
                  <span className="rag-doc-type">{item.type}</span>
                  <span className="rag-score">
                    <b>{Math.round(item.score * 1000) / 10}%</b> 相关度
                  </span>
                </div>
                <h3>{item.title}</h3>
                <p>{item.snippet || item.content}</p>
                <div className="rag-score-bar">
                  <span style={{ width: Math.round(item.score * 100) + "%" }} />
                </div>
                <div className="rag-result-meta">
                  <span>BM25 {item.bm25}</span>
                  <span>TF-IDF {item.similarity}</span>
                  {item.localSimilarity !== undefined ? <span>本地向量 {item.localSimilarity}</span> : null}
                  {item.embeddingSimilarity !== undefined ? (
                    <span>Embedding {item.embeddingSimilarity}</span>
                  ) : null}
                  <span>关键词覆盖 {Math.round(item.coverage * 100)}%</span>
                  {item.mmrScore !== undefined ? <span>MMR {item.mmrScore}</span> : null}
                  {item.matchedQueries && item.matchedQueries > 1 ? (
                    <span>命中 {item.matchedQueries} 路子查询</span>
                  ) : null}
                  <span className="rag-chunk-id">{item.id}</span>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="cap-empty">
            <Icon name="search" size={24} />
            <p>检索结果将按相关度排序显示，并标注 BM25、TF-IDF 与覆盖度。</p>
          </div>
        )}
      </div>

      <div className="value-metric-strip">
        <MetricCard
          label="Embedding 状态"
          value={evalData?.embeddingActive ? "已启用" : "本地向量"}
          hint={evalData?.embeddingModel || "BM25 + TF-IDF + 192 维字符向量"}
          icon="layers"
          tone="blue"
        />
        <MetricCard
          label="索引文档"
          value={evalData?.documentCount ?? 26}
          hint="支持网页链接与文件导入用户文档"
          icon="book-open"
          tone="mint"
        />
        <MetricCard
          label="评测题数"
          value={evalData?.queries ?? 65}
          hint={`Hit@5 ${Math.round((evalData?.metrics.hitRate ?? 0) * 100)}% · 拒答 ${Math.round((evalData?.metrics.abstentionRate ?? 0) * 100)}%`}
          icon="target"
          tone="violet"
        />
        <MetricCard
          label="检索模式"
          value={evalData?.embeddingActive ? "混合语义" : "混合向量"}
          hint={result?.mmrApplied ? "MMR 多样性 · 冲突检测 · 置信度校准" : "可解释分数"}
          icon="search"
          tone="amber"
        />
      </div>
    </div>
  );
}
