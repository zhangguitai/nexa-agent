/**
 * demo-reply.mjs — 意图驱动的本地演示回复引擎
 *
 * 设计目标：让"答案与问题对应"。旧实现用几个宽泛正则命中后返回写死模板，
 * 导致用户问"机会和风险"却只得到固定竞品文案。本引擎改为：
 *   1) 从提问中抽取多个"意图维度"（competitor / opportunity / risk / ...）；
 *   2) 每个维度对应一个内容块（标题 + 段落 + 证据来源）；
 *   3) 按命中的维度拼接答案，并按维度选择工具轨迹。
 * 问什么答什么：问机会答机会，问风险答风险，两者都问就都答。
 *
 * 纯函数、无副作用、无外部依赖，可被 Node 服务端与浏览器前端共用。
 */

/** 意图维度定义：正则 + 语义标签。顺序不影响结果，所有命中项都会纳入。 */
export const INTENTS = [
  // 身份/能力询问：精确匹配自我介绍类问句，避免误伤"你能帮我分析…"这类带实质任务的提问。
  { key: "identity", re: /你是(干什么的|谁|什么|干嘛的|做什么的|干啥的)|你是什么|你(都)?(能|会|可以)?(帮(我)?)?(干|做)(啥|嘛|什么的?)|你(都)?会(什么|啥|嘛)|你(都)?有(什么|哪些)(功能|能力|本事)|你的(功能|能力|本事)|介绍(一下)?(你|自己|下你自己)|自我介绍|你是.*agent|能帮我做什么/i, label: "自我介绍" },
  { key: "greeting", re: /^(你好|您好|早上好|中午好|下午好|晚上好|好呀|哈喽|嗨+|hi+|hello|hey|thanks|thank you|谢谢|感谢|多谢)[!！。.\s]*$/i, label: "问候" },
  { key: "creation", re: /写(一封|一篇|个|段)?(邮件|文案|稿|方案|大纲|总结|报告|简介)|帮我写|翻译|润色|PPT|写首|写个.*(文案|邮件|大纲)|起草/i, label: "内容创作" },
  { key: "planning", re: /规划任务|制定计划|安排任务|拆解任务|帮我规划|做个计划|待办清单|任务分解/i, label: "任务规划" },
  { key: "risk", re: /风险|隐患|威胁|挑战|短板|劣势|痛点|危险|规避|downside|risk/i, label: "风险" },
  { key: "opportunity", re: /机会|机遇|空间|增长点|商机|利好|opportunity/i, label: "机会" },
  { key: "competitor", re: /竞品|竞对|市场|雷达|对标|友商|对手|competitor/i, label: "竞品" },
  { key: "weekly", re: /周报|周总结|运营|复盘|数据表现|活跃|留存率|销售数据|销售额|业绩|营收|数据怎么样|activation|retention/i, label: "运营数据" },
  { key: "channel", re: /渠道|获客|来源|引流|channel/i, label: "渠道" },
  { key: "meeting", re: /会议|纪要|行动项|待办|安排|meeting/i, label: "会议" },
  { key: "retention", re: /留存|流失|回购|复购|回访/i, label: "留存" },
  { key: "customer", re: /客户反馈|用户反馈|客诉|满意度|客户声音|voice/i, label: "客户反馈" },
  { key: "pricing", re: /定价|价格|商业模式|变现|收费|pricing/i, label: "定价" }
];

/** 证据来源库：按 key 索引，拼装时去重。同一维度可关联多份来源。 */
const METRIC_SOURCE = { id: "metric-project", title: "项目运营指标（实时）", type: "指标快照" };
const RELEASE = { id: "kb-product-release", title: "Agent Studio 2.4 发布说明", type: "产品文档" };
const COMPETITOR = { id: "kb-competitor", title: "AI Agent 产品竞品追踪", type: "市场情报" };
const CUSTOMER = { id: "kb-customer-voice", title: "客户反馈主题聚类（11 月）", type: "客户洞察" };
const GROWTH = { id: "kb-growth-playbook", title: "2026 Q4 增长运营手册", type: "策略文档" };
const TEMPLATE = { id: "kb-onboarding-template", title: "客户成功模板库使用说明", type: "操作指南" };
const PRICING = { id: "kb-pricing", title: "企业版定价与商务政策", type: "商业资料" };
const SECURITY = { id: "kb-security", title: "企业数据安全与权限规范", type: "制度规范" };

const SOURCES = {
  // identity / greeting 为自我介绍与寒暄，不涉及事实检索，不附证据来源。
  greeting: [],
  competitor: [COMPETITOR],
  customer: [CUSTOMER],
  weekly: [METRIC_SOURCE, GROWTH],
  retention: [METRIC_SOURCE, GROWTH, TEMPLATE],
  channel: [METRIC_SOURCE, GROWTH],
  meeting: [RELEASE],
  opportunity: [COMPETITOR, CUSTOMER],
  risk: [COMPETITOR, CUSTOMER, SECURITY],
  pricing: [PRICING],
  creation: [RELEASE, TEMPLATE],
  planning: [GROWTH, RELEASE]
};

/** 工具轨迹库：每个意图维度需要哪些工具取证。 */
/** @type {Record<string, {name:string,label:string,detail:string,status:"done"|"error"|"running"}>} */
const TRACE = {
  identity: { name: "search_knowledge", label: "企业知识检索", detail: "检索产品能力说明", status: "done" },
  competitor: { name: "search_knowledge", label: "企业知识检索", detail: "检索竞品与市场情报", status: "done" },
  opportunity: { name: "search_knowledge", label: "企业知识检索", detail: "检索市场机会与客户反馈", status: "done" },
  risk: { name: "search_knowledge", label: "企业知识检索", detail: "检索风险与合规要点", status: "done" },
  weekly: { name: "get_project_metrics", label: "读取项目指标", detail: "获取活跃、激活与留存数据", status: "done" },
  retention: { name: "get_project_metrics", label: "读取项目指标", detail: "获取留存与流失数据", status: "done" },
  channel: { name: "get_project_metrics", label: "读取项目指标", detail: "获取分渠道转化数据", status: "done" },
  meeting: { name: "create_follow_up", label: "创建后续任务", detail: "生成会议行动项", status: "done" },
  customer: { name: "search_knowledge", label: "企业知识检索", detail: "检索客户反馈主题", status: "done" },
  pricing: { name: "search_knowledge", label: "企业知识检索", detail: "检索定价与商业模式资料", status: "done" },
  creation: { name: "search_knowledge", label: "企业知识检索", detail: "检索写作模板与规范", status: "done" },
  planning: { name: "create_follow_up", label: "创建后续任务", detail: "拆解任务并生成待办", status: "done" }
  // greeting 是纯寒暄，不需要工具取证，故不定义。
};

/** 内容块：每个维度一段，标题用 markdown 粗体，正文紧扣该维度。 */
const BLOCKS = {
  identity: `我是 **NEXA**，一个面向企业团队的 AI Agent 工作台助手。我能帮你做这些事：
- **智能对话与任务规划**：理解目标后自主拆解步骤、调用工具并交付结构化结果（如周报、竞品分析、会议纪要）。
- **企业知识检索（RAG）**：基于知识库做语义检索，回答带证据来源与相关度分数。
- **多模态创作**：上传图片做视觉分析，支持语音输入与朗读。
- **多工具协作**：连接飞书、企业微信、Notion、GitHub 等，通过工具调用完成跨系统任务。
- **安全可控**：内置提示词注入检测、隐私脱敏与内容兜底，全过程可追溯。

你可以直接用自然语言提需求，例如「分析竞品的机会和风险」「生成本周运营周报」。当前为本地演示模式，配置模型密钥后可获得真实模型的完整推理。`,

  greeting: `你好！我是 **NEXA**，很高兴为你服务。

我可以直接帮你分析业务问题、生成报告、检索知识库、处理图片或规划任务。试试这样问我：
- 「分析竞品的机会和风险」
- 「生成本周运营周报」
- 「客户反馈里有哪些高频问题」`,

  creation: `**内容创作助手**

我可以帮你起草各类业务内容，包括邮件、文案、方案大纲、会议纪要和翻译润色。为了让输出更贴合需求，建议补充：
1. **受众与场景**：写给谁、用于什么场合。
2. **核心要点**：必须包含的信息与结论。
3. **格式与语气**：正式/简洁、字数与结构要求。

当前为本地演示模式；配置模型密钥后即可生成完整成稿。你也可以先给我一个主题，我按上面的结构帮你搭好骨架。`,

  planning: `**任务规划**

我可以把目标拆解为可执行、可跟踪的任务清单。以"上线新功能"为例，典型拆解为：
1. **目标与范围**：明确交付物、负责人与截止时间。
2. **依赖识别**：梳理需要调用的数据、工具与协作方。
3. **里程碑**：拆成可验收的阶段，并设置人工审批点。
4. **风险预案**：标注关键路径与兜底方案。

把你的具体目标告诉我（例如"策划一场产品发布"），我会按这个结构生成带负责人和时间的待办。当前为本地演示模式，配置模型密钥后可自动生成并写入任务系统。`,

  competitor: `**竞品动态**
- 近期竞品重点集中在多 Agent 协作、可视化编排和企业级权限审计。
- 客户最关注可观测性、数据隔离和 SaaS 工具连接数量。
- 差异机会在于低门槛中文工作流与过程可解释性。`,

  opportunity: `**市场机会**
- 差异机会在于低门槛中文工作流与过程可解释性，这是竞品尚未充分覆盖的方向。
- 客户反馈中提及率最高的问题是工作流节点配置学习成本、飞书通知格式不灵活与运行失败原因不透明。
- 正面反馈集中在知识库回答准确率和任务自动拆分能力，可作为对外传播重点。`,

  risk: `**市场风险**
- 近期竞品重点集中在多 Agent 协作、可视化编排和企业级权限审计，功能趋同会削弱差异化优势。
- 客户反馈指出，运行失败原因不透明是高频问题之一。
- 企业数据安全规范要求对外工具调用需记录发起人、Agent、参数摘要和返回状态，生产工作流发布前必须完成人工审批。`,

  weekly: `**运营数据概览**
- 周活跃团队 1,286，环比增长 12.4%。
- 新用户激活率 61.8%，环比提升 3.2 个百分点。
- 周留存率 74.6%，环比下降 1.1 个百分点。
- Q4 北极星指标为周活跃团队数，核心抓手是新用户首日激活、模板复用率和团队邀请率。`,

  channel: `**渠道表现**
- 第一增长渠道为产品内邀请，占新增团队 38.2%。
- 运营周报需要同时展示漏斗转化、渠道质量与流失原因，并对异常指标给出归因假设。
- 核心抓手是新用户首日激活、模板复用率和团队邀请率。`,

  retention: `**留存分析**
- 周留存率 74.6%，环比下降 1.1 个百分点。
- 模板复用率是新用户激活的关键预测指标，未复用模板的团队 7 日留存显著偏低。
- 运营周报需要同时展示漏斗转化、渠道质量与流失原因，并对异常指标给出归因假设。`,

  meeting: `**会议结论与行动项**
1. 产品：补充工作流节点配置引导与运行失败原因说明，负责人陈曦，11 月 16 日前完成。
2. 研发：完善工作流版本管理、人工审批节点和运行回放，负责人周青，11 月 18 日前完成。
3. 运营：制作 5 分钟客户演示视频，负责人林默，11 月 19 日前完成。`,

  customer: `**客户反馈要点**
- 本月反馈中频率最高的问题依次是工作流节点配置学习成本、飞书通知格式不灵活、运行失败原因不透明。
- 正面反馈集中在知识库回答准确率和任务自动拆分能力。`,

  pricing: `**定价与商业模式**
- 企业版按团队席位计费，标准版每人每月 68 元，专业版 128 元，包含更高额度与专属支持。
- 年付客户可享 8 折优惠，教育与非营利机构可申请公益折扣。
- 合同期一年起，支持私有化部署与数据不出域方案。`
};

const GENERIC = {
  content: `### 任务已拆解

我已理解你的目标，并基于企业知识库完成了第一轮信息整理。

**建议执行路径**
1. 明确交付物格式与截止时间。
2. 调用项目指标、知识库和协作工具补齐事实。
3. 生成初稿后执行一次完整性与一致性校验。
4. 经你确认后发送到指定渠道。

当前处于本地演示模式。配置真实模型密钥后，Agent 会根据实际任务自主选择工具、执行多轮推理并返回结果。你也可以继续补充目标、受众或截止时间，我会据此细化方案。`,
  toolTrace: [TRACE.competitor],
  sources: [COMPETITOR],
  intents: []
};

/**
 * 从提问中抽取命中的意图维度（去重、保持 INTENTS 顺序）。
 * @param {string} prompt
 * @returns {Array<{key:string,label:string}>}
 */
export function detectIntents(prompt) {
  const text = String(prompt || "");
  return INTENTS.filter((it) => it.re.test(text)).map((it) => ({ key: it.key, label: it.label }));
}

/**
 * 生成与提问对应的演示回复（前后端共用同一意图引擎）。
 * @param {string} prompt 用户输入
 * @returns {{content:string, toolTrace:Array<{name:string,label:string,detail:string,status:"done"|"error"|"running"}>, sources:Array<{id:string,title:string,type:string}>, plan:string[], intents:string[]}}
 */
export function createDemoReply(prompt) {
  const intents = detectIntents(prompt);
  if (!intents.length) {
    return { ...GENERIC, plan: ["理解目标与交付标准", "企业知识检索", "校验结果并生成交付物"] };
  }

  const keys = intents.map((it) => it.key);
  // 标题：优先用具体维度命名，让答案一眼看出回应了什么问题。
  const labels = intents.map((it) => it.label);
  const TITLE_MAP = { identity: "NEXA 能为你做什么", greeting: "你好呀", creation: "内容创作助手", planning: "任务规划" };
  const singleTitle = TITLE_MAP[keys[0]];
  const title = keys.length === 1 && singleTitle
    ? `### ${singleTitle}`
    : labels.length <= 2
      ? `### ${labels.join("与")}分析`
      : `### ${labels.slice(0, 2).join("与")}等 ${labels.length} 项分析`;

  const body = keys.map((key) => BLOCKS[key]).filter(Boolean).join("\n\n");
  // 这些块自带完整说明，无需再追加通用结尾。
  const selfContained = keys.length === 1 && ["identity", "greeting", "creation", "planning"].includes(keys[0]);
  const closing = selfContained
    ? ""
    : `\n\n> 以上结论来自企业知识库检索。当前为本地演示模式，配置真实模型密钥后可获得基于实时数据的完整推理。`;

  const traceSeen = new Set();
  const toolTrace = [];
  const sourceSeen = new Set();
  const sources = [];
  for (const key of keys) {
    if (TRACE[key] && !traceSeen.has(TRACE[key].label)) {
      traceSeen.add(TRACE[key].label);
      toolTrace.push({ ...TRACE[key] });
    }
    const keySources = Array.isArray(SOURCES[key]) ? SOURCES[key] : SOURCES[key] ? [SOURCES[key]] : [];
    for (const source of keySources) {
      if (!sourceSeen.has(source.id)) {
        sourceSeen.add(source.id);
        sources.push({ ...source });
      }
    }
  }
  // 无来源维度（如问候）不强行挂接竞品文档，避免把无关来源当成证据。

  const plan = ["理解目标与交付标准", ...toolTrace.map((t) => t.label), "校验结果并生成交付物"];

  return {
    content: `${title}\n\n${body}${closing}`,
    toolTrace,
    sources,
    plan,
    intents: keys
  };
}

// 浏览器环境：挂到全局供前端脚本复用同一套引擎（Node 下 window 不存在，安全跳过）。
if (typeof window !== "undefined") {
  window.NEXA_DEMO_REPLY = { createDemoReply, detectIntents, INTENTS };
}
