import { useCallback, useEffect, useState } from "react";
import { calculateRoi } from "../lib/roi";
import { getMeasuredRoi } from "../services/api";
import { useAppStore } from "../store/useAppStore";
import { useToastStore } from "../store/useToastStore";
import type { MeasuredRoi, ViewId } from "../types";
import { Icon } from "../components/Icon";
import { MetricCard } from "../components/MetricCard";
import { PageHeader } from "../components/PageHeader";

export function ValueView({ onNavigate }: { onNavigate: (view: ViewId) => void }) {
  const value = useAppStore((state) => state.value);
  const setValue = useAppStore((state) => state.setValue);
  const health = useAppStore((state) => state.health);
  const pushToast = useToastStore((state) => state.push);
  const roi = calculateRoi(value);
  const [measured, setMeasured] = useState<MeasuredRoi | null>(null);
  const [baseline, setBaseline] = useState(12);
  const [measuredLoading, setMeasuredLoading] = useState(false);

  const refreshMeasured = useCallback(
    async (showToast = false) => {
      setMeasuredLoading(true);
      try {
        const data = await getMeasuredRoi(baseline);
        setMeasured(data);
        if (showToast) {
          pushToast(
            "实测基线已刷新",
            `已聚合 ${data.ledger.totalRuns} 次运行 · 平均耗时 ${(data.ledger.avgDurationMs / 1000).toFixed(1)}s`,
            "success",
          );
        }
      } catch (error) {
        if (showToast) {
          pushToast("实测数据读取失败", error instanceof Error ? error.message : "未知错误", "warning");
        }
      } finally {
        setMeasuredLoading(false);
      }
    },
    [baseline, pushToast],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void refreshMeasured(false), 260);
    return () => window.clearTimeout(timer);
  }, [refreshMeasured]);

  const exportRoiReport = () => {
    const lines = [
      "# NEXA 投入产出测算报告",
      "",
      `导出时间：${new Date().toLocaleString("zh-CN")}`,
      "",
      "## 输入假设",
      `- 团队席位：${value.seats}`,
      `- 人均每周节省：${value.hoursSaved} 小时`,
      `- 人均小时成本：¥${value.hourlyCost}`,
      `- 订阅方案：${value.plan === "pro" ? "专业版 ¥128/人/月" : "标准版 ¥68/人/月"}`,
      "",
      "## 测算结果",
      `- 年度节省人力成本：¥${roi.annualSavings.toLocaleString("zh-CN")}`,
      `- 年度订阅成本：¥${roi.annualCost.toLocaleString("zh-CN")}`,
      `- 年度净收益：${roi.net >= 0 ? "+" : "-"}¥${Math.abs(roi.net).toLocaleString("zh-CN")}`,
      `- 投资回报率：${roi.roiPercent >= 0 ? "+" : ""}${roi.roiPercent}%`,
      `- 盈亏平衡点：每人每周节省 ${roi.breakEvenHours.toFixed(1)} 小时`,
      "",
      "## 账本实测基线",
    ];
    if (measured) {
      lines.push(
        `- 服务端运行账本：${measured.ledger.totalRuns} 次运行（成功 ${measured.ledger.successRuns} / 失败 ${measured.ledger.failedRuns}）`,
        `- 成功率：${measured.ledger.successRate}%`,
        `- 平均耗时：${(measured.ledger.avgDurationMs / 1000).toFixed(2)}s · 累计 Agent 耗时 ${measured.ledger.agentMinutes} 分钟`,
        `- 工具调用：${measured.ledger.toolCalls} 次 · 证据引用：${measured.ledger.sources} 条`,
        `- 人工处理基线（可调假设）：${measured.baseline.minutesPerRun} 分钟/次`,
        `- 实测累计节省：${measured.estimate.savedHours} 小时（${measured.estimate.savedMinutes} 分钟）`,
        `- 可回放记录：${measured.evidence.replayableRuns} 条 · 证据包已封存：${measured.ledger.sealedRuns} 条 · 审计记录：${measured.evidence.auditEntries} 条`,
      );
    } else {
      lines.push("- 尚未读取到实测数据，请刷新页面后重新导出。");
    }
    lines.push(
      "",
      "## 口径说明",
      "年度节省 = 席位 × 每周节省小时 × 52 周 × 小时成本；成本 = 席位 × 月单价 × 12。",
      "账本实测仅统计本机服务端运行记录，人工处理基线为可调整假设；本报告不代表已签约客户或审计后业绩。",
    );
    const blob = new Blob([lines.join("\n")], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "nexa-roi-report.md";
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    pushToast("ROI 报告已导出", "已保存为 nexa-roi-report.md，包含输入假设与口径说明", "success");
  };

  return (
    <div className="view value-view">
      <PageHeader
        eyebrow="SOCIAL VALUE & BUSINESS MODEL"
        title="价值与商业论证"
        subtitle={
          <>
            把「AI 能做什么」落到「为谁省了多少时间、为什么可持续」。<strong>所有测算参数可自行修改</strong>
            ，假设透明，不冒充真实客户数据。
          </>
        }
        actions={
          <button className="secondary-button" type="button" onClick={exportRoiReport}>
            <Icon name="download" size={16} /> 导出 ROI 报告
          </button>
        }
      />

      <div className="value-hero">
        <div className="value-hero-card mint">
          <Icon name="heart-handshake" size={22} />
          <h2>技术普惠</h2>
          <p>
            自然语言替代复杂配置，让运营、教务、行政等非技术岗位也能编排多智能体工作流；键盘全流程、高对比度主题与语义化标签降低使用门槛。
          </p>
        </div>
        <div className="value-hero-card blue">
          <Icon name="shield-check" size={22} />
          <h2>数据安全</h2>
          <p>
            知识库与像素特征可留在本地，敏感字段进入模型前自动脱敏；用户可导出或删除个人数据，工具白名单、人工审批与审计轨迹满足企业合规要求。
          </p>
        </div>
        <div className="value-hero-card amber">
          <Icon name="trending-up" size={22} />
          <h2>可持续商业</h2>
          <p>
            席位订阅打底，私有化部署与增量额度增值；教育和非营利场景可申请公益折扣，兼顾市场空间与社会效益。
          </p>
        </div>
      </div>

      <div className="value-metric-strip">
        <MetricCard
          label="知识库文档"
          value={health?.ragDocuments ?? 26}
          hint="支持网页链接与文件导入"
          icon="book-open"
          tone="mint"
        />
        <MetricCard
          label="索引分块"
          value={health?.ragChunks ?? 47}
          hint={
            health?.ragRetrievalMode === "embedding+bm25-hybrid"
              ? "Embedding + BM25"
              : "BM25 + TF-IDF + 本地向量"
          }
          icon="layers"
          tone="blue"
        />
        <MetricCard
          label="离线评测"
          value="65 题"
          hint="58 可回答 + 7 应拒答 · 四类分层"
          icon="target"
          tone="violet"
        />
        <MetricCard
          label="MCP 工具"
          value={health?.mcpTools ?? 11}
          hint="JSON-RPC 2.0 可执行"
          icon="webhook"
          tone="amber"
        />
      </div>

      <div className="panel measured-panel">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">LEDGER-MEASURED CALIBRATION</span>
            <h2>账本实测校准</h2>
          </div>
          <button
            className="secondary-button"
            type="button"
            onClick={() => void refreshMeasured(true)}
            disabled={measuredLoading}
          >
            <Icon name={measuredLoading ? "loader-circle" : "refresh"} size={15} />
            {measuredLoading ? "聚合中…" : "刷新实测"}
          </button>
        </div>
        <p className="measured-copy">
          不用假设代替证据：以下指标直接聚合服务端运行账本的真实记录（运行次数、耗时、工具调用、证据量、可回放记录与审计条数）。
          人工处理基线为可调假设，单独列示，便于区分「实测」与「估算」。
        </p>
        {measured ? (
          <>
            <div className="measured-grid">
              <div className="measured-stat">
                <small>账本运行次数</small>
                <strong>{measured.ledger.totalRuns}</strong>
                <span>
                  成功 {measured.ledger.successRuns} · 失败 {measured.ledger.failedRuns} · 成功率{" "}
                  {measured.ledger.successRate}%
                </span>
              </div>
              <div className="measured-stat">
                <small>平均执行耗时</small>
                <strong>{(measured.ledger.avgDurationMs / 1000).toFixed(2)}s</strong>
                <span>累计 Agent 耗时 {measured.ledger.agentMinutes} 分钟</span>
              </div>
              <div className="measured-stat">
                <small>工具调用 / 证据引用</small>
                <strong>
                  {measured.ledger.toolCalls} / {measured.ledger.sources}
                </strong>
                <span>来自账本 trace 与 sources 字段聚合</span>
              </div>
              <div className="measured-stat">
                <small>可回放 / 证据封存</small>
                <strong>
                  {measured.ledger.replayableRuns} / {measured.ledger.sealedRuns}
                </strong>
                <span>时间线回放 · SHA-256 可验证证据包</span>
              </div>
            </div>
            <div className="measured-calibrate">
              <label className="measured-baseline">
                <span>人工处理基线（可调假设）：{baseline} 分钟/次</span>
                <input
                  type="range"
                  min={5}
                  max={60}
                  step={1}
                  value={baseline}
                  onChange={(event) => setBaseline(Number(event.target.value))}
                />
                <small>基线越高，实测节省越多；调低基线可做保守压力测试（演示：5 分钟/次）。</small>
              </label>
              <div className="measured-estimate">
                <small>按当前基线的实测累计节省</small>
                <strong>{measured.estimate.savedHours} 小时</strong>
                <span>
                  折合 {measured.estimate.savedMinutes} 分钟 · {measured.estimate.note}
                </span>
              </div>
            </div>
            <div className="measured-foot">
              <span>
                知识库 {measured.evidence.documents} 文档 / {measured.evidence.chunks} 分块 · 审计{" "}
                {measured.evidence.auditEntries} 条 · 待审批 {measured.evidence.approvalsPending} 项 · 已审批{" "}
                {measured.evidence.approvalsApproved} 项
              </span>
              <button className="text-button small" type="button" onClick={() => onNavigate("runs")}>
                查看运行账本 <Icon name="arrow-right" size={13} />
              </button>
            </div>
          </>
        ) : (
          <div className="cap-empty compact">
            <Icon name="loader-circle" size={22} />
            <p>正在聚合服务端运行账本…</p>
          </div>
        )}
      </div>

      <div className="value-main-grid">
        <section className="panel roi-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">INTERACTIVE ROI MODEL</span>
              <h2>投入产出测算器</h2>
            </div>
            <span className="trace-badge">参数可调 · 实时计算</span>
          </div>
          <div className="roi-inputs">
            <label className="config-field">
              <span>团队席位数：{value.seats}</span>
              <input
                type="range"
                min={1}
                max={200}
                value={value.seats}
                onChange={(event) => setValue({ seats: Number(event.target.value) })}
              />
            </label>
            <label className="config-field">
              <span>人均每周节省小时：{value.hoursSaved}</span>
              <input
                type="range"
                min={0}
                max={20}
                step={0.5}
                value={value.hoursSaved}
                onChange={(event) => setValue({ hoursSaved: Number(event.target.value) })}
              />
            </label>
            <label className="config-field">
              <span>人均小时成本（元）</span>
              <input
                type="number"
                min={1}
                max={5000}
                value={value.hourlyCost}
                onChange={(event) => setValue({ hourlyCost: Math.max(1, Number(event.target.value) || 1) })}
              />
            </label>
            <label className="config-field">
              <span>订阅方案</span>
              <select
                value={value.plan}
                onChange={(event) => setValue({ plan: event.target.value === "pro" ? "pro" : "standard" })}
              >
                <option value="standard">标准版 ¥68 / 人 / 月</option>
                <option value="pro">专业版 ¥128 / 人 / 月</option>
              </select>
            </label>
          </div>
          <div className={"roi-result " + (roi.positive ? "positive" : "negative")}>
            <div>
              <small>年度节省人力成本</small>
              <strong>¥{roi.annualSavings.toLocaleString("zh-CN")}</strong>
            </div>
            <div>
              <small>年度订阅成本</small>
              <strong>¥{roi.annualCost.toLocaleString("zh-CN")}</strong>
            </div>
            <div>
              <small>净收益</small>
              <strong>
                {roi.net >= 0 ? "+" : "-"}¥{Math.abs(roi.net).toLocaleString("zh-CN")}
              </strong>
            </div>
            <div>
              <small>投资回报率</small>
              <strong>
                {roi.roiPercent >= 0 ? "+" : ""}
                {roi.roiPercent}%
              </strong>
            </div>
            <p>
              盈亏平衡点：每人每周节省 <b>{roi.breakEvenHours.toFixed(1)} 小时</b>即可覆盖订阅成本。
            </p>
          </div>
          <p className="roi-note">
            测算口径：年度节省 = 席位 × 每周节省小时 × 52 周 × 小时成本；成本 = 席位 × 月单价 ×
            12。数值为可复核的演示假设，不代表已签约客户数据。
          </p>
        </section>

        <section className="panel value-model-panel">
          <div className="panel-heading">
            <div>
              <span className="section-kicker">MONETIZATION</span>
              <h2>三层商业模式</h2>
            </div>
          </div>
          <div className="value-model-list">
            <div>
              <span>01</span>
              <div>
                <strong>席位订阅</strong>
                <small>标准版 / 专业版按月或年付费，覆盖中小团队与成长型企业。</small>
              </div>
            </div>
            <div>
              <span>02</span>
              <div>
                <strong>私有化部署</strong>
                <small>面向教育、政务与合规敏感行业，提供数据不出域的知识库与模型接入。</small>
              </div>
            </div>
            <div>
              <span>03</span>
              <div>
                <strong>增值用量</strong>
                <small>高级视觉模型额度、额外知识库容量与自动化运行包按量计费。</small>
              </div>
            </div>
          </div>
          <div className="value-model-foot">
            <Icon name="info" size={16} />
            <p>
              当前项目已具备完整前端工程与可扩展接口；商业数据以「假设模型 +
              可替换数据源」方式呈现，避免把演示数据包装成真实业绩。
            </p>
          </div>
        </section>
      </div>

      <div className="panel value-evidence-panel">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">VALIDATION EVIDENCE</span>
            <h2>可现场复核的能力证据</h2>
          </div>
        </div>
        <div className="value-evidence-grid">
          <button type="button" onClick={() => onNavigate("raglab")}>
            <Icon name="layers" size={18} />
            <strong>RAG 混合检索评测</strong>
            <small>
              65 道分层评测题（单跳 / 多文档 / 同义改写 / 应拒答）· Hit@5 / MRR / nDCG@5 / 拒答准确率实时计算
            </small>
          </button>
          <button type="button" onClick={() => onNavigate("mcp")}>
            <Icon name="webhook" size={18} />
            <strong>MCP 协议调用</strong>
            <small>11 个可执行工具（7 个策略白名单）· initialize / tools/call / resources/read</small>
          </button>
          <button type="button" onClick={() => onNavigate("safety")}>
            <Icon name="shield-check" size={18} />
            <strong>安全护栏扫描</strong>
            <small>注入拦截与 PII 脱敏可交互验证</small>
          </button>
          <button type="button" onClick={() => onNavigate("workflow")}>
            <Icon name="workflow" size={18} />
            <strong>自然语言生成工作流</strong>
            <small>目标 → 节点生成 → 四角色真实 SSE 执行</small>
          </button>
          <button type="button" onClick={() => onNavigate("knowledge")}>
            <Icon name="shield-check" size={18} />
            <strong>数据权利闭环</strong>
            <small>用户文档可导出、可删除；删除后实时重建 RAG 索引并同步 MCP 快照</small>
          </button>
          <button type="button" onClick={() => onNavigate("runs")}>
            <Icon name="activity" size={18} />
            <strong>服务端运行账本</strong>
            <small>真实记录每轮对话与工作流的耗时、模式、证据来源和完整轨迹</small>
          </button>
        </div>
      </div>
    </div>
  );
}
