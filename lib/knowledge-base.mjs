/**
 * NEXA 内置企业知识库与 RAG 离线评测集
 * ---------------------------------------------------------------------------
 * 单独成模块，便于扩充语料、分层评测与单元测试。
 */

export const BUILTIN_KNOWLEDGE = [
  {
    id: "kb-growth-playbook",
    title: "2026 Q4 增长运营手册",
    type: "策略文档",
    updated: "2026-11-12",
    content:
      "Q4 北极星指标为周活跃团队数。核心抓手是新用户首日激活、模板复用率和团队邀请率。运营周报需要同时展示漏斗转化、渠道质量与流失原因，并对异常指标给出归因假设。",
  },
  {
    id: "kb-product-release",
    title: "Agent Studio 2.4 发布说明",
    type: "产品文档",
    updated: "2026-11-10",
    content:
      "Agent Studio 2.4 新增工作流版本管理、人工审批节点和运行回放。支持接入飞书、企业微信、Notion 与自定义 REST API。运行数据保留 90 天。",
  },
  {
    id: "kb-competitor",
    title: "AI Agent 产品竞品追踪",
    type: "市场情报",
    updated: "2026-11-13",
    content:
      "近期竞品重点集中在多 Agent 协作、可视化编排和企业级权限审计。客户最关注可观测性、数据隔离和 SaaS 工具连接数量。差异机会在于低门槛中文工作流与过程可解释性。",
  },
  {
    id: "kb-customer-voice",
    title: "客户反馈主题聚类（11 月）",
    type: "客户洞察",
    updated: "2026-11-11",
    content:
      "本月反馈中出现频率最高的问题依次是：工作流节点配置学习成本、飞书通知格式不灵活、运行失败原因不透明。正面反馈集中在知识库回答准确率和任务自动拆分能力。",
  },
  {
    id: "kb-security",
    title: "企业数据安全与权限规范",
    type: "制度规范",
    updated: "2026-10-28",
    content:
      "知识库检索遵循最小权限原则。敏感文档不得发送至外部模型上下文；对外工具调用需记录发起人、Agent、参数摘要和返回状态。生产工作流发布前必须完成人工审批。",
  },
  {
    id: "kb-onboarding",
    title: "新员工入职与权限开通指南",
    type: "流程手册",
    updated: "2026-09-18",
    content:
      "新员工入职当天由 HR 创建账号，默认加入所在部门空间。首日必须完成安全培训与设备绑定。知识库权限按角色最小化分配，研发岗默认可访问产品文档与代码仓库索引，财务数据需单独申请。试用期内的文档访问记录纳入月度审计。",
  },
  {
    id: "kb-pricing",
    title: "企业版定价与商务政策",
    type: "商业资料",
    updated: "2026-11-05",
    content:
      "企业版按团队席位计费，标准版每人每月 68 元，专业版 128 元，包含更高额度与专属支持。年付客户可享 8 折优惠。教育与非营利机构可申请公益折扣。合同期一年起，支持私有化部署与数据不出域方案。",
  },
  {
    id: "kb-incident",
    title: "线上故障复盘与应急预案",
    type: "复盘报告",
    updated: "2026-10-22",
    content:
      "上次 P1 故障根因为工作流重试风暴，导致任务队列积压 23 分钟。应急预案要求：先熔断异常节点，再回滚至上一版本，最后逐条重放失败任务。事后需在 24 小时内产出复盘报告，明确根因、影响面与改进项，并补充回归用例。",
  },
  {
    id: "kb-api-guide",
    title: "开放 API 与 Webhook 接入指南",
    type: "技术文档",
    updated: "2026-11-02",
    content:
      "开放 API 采用 Bearer Token 鉴权，所有写操作需附带幂等键。Webhook 支持任务完成、失败与审批三类事件，签名使用 HMAC-SHA256。回调失败按 1 分钟、5 分钟、15 分钟三次退避重试，连续失败会转入死信队列并触发告警。",
  },
  {
    id: "kb-onboarding-template",
    title: "客户成功模板库使用说明",
    type: "操作指南",
    updated: "2026-10-30",
    content:
      "模板库按行业分为电商、教育、制造与 SaaS 四类。首次使用建议从「周报自动生成」模板起步，平均 8 分钟可完成首个流程。模板复用率是新用户激活的关键预测指标，未复用模板的团队 7 日留存显著偏低。",
  },
  {
    id: "kb-compliance",
    title: "数据合规与出境要求",
    type: "制度规范",
    updated: "2026-09-30",
    content:
      "个人信息处理遵循最小必要与告知同意原则。涉及个人信息的数据集不得出境，跨境团队须使用本地化模型实例。审计日志至少保留 180 天，包含访问主体、时间、操作类型与结果。敏感字段在检索前必须脱敏。",
  },
  {
    id: "kb-commercial",
    title: "商业化定价与套餐方案",
    type: "商业资料",
    updated: "2026-11-05",
    content:
      "团队版按席位计费，适合 10 人以内小团队；企业版增加 SSO、审计日志与私有化部署选项。增值服务包括额外知识库容量与高级视觉模型额度。教育和非营利场景可申请公益折扣，需提交机构证明。",
  },
  {
    id: "kb-api-spec",
    title: "开放平台错误码与限流说明",
    type: "技术文档",
    updated: "2026-11-14",
    content:
      "接口统一返回 JSON，code 为 0 表示成功。常见错误：4001 参数校验失败、4010 密钥无效、4030 权限不足、4290 触发限流、5000 服务内部错误。默认限流为每分钟 120 次请求，企业版可申请提升配额。限流响应头包含 Retry-After 字段。",
  },
  {
    id: "kb-accessibility",
    title: "无障碍与包容性设计准则",
    type: "设计规范",
    updated: "2026-11-08",
    content:
      "产品需支持键盘全流程操作、语义化标签与高对比度主题。所有交互控件提供文本标签、可见焦点态与跳过导航入口，动效遵循 prefers-reduced-motion 偏好。语音输入以普通话为主；如需扩展粤语等方言，必须单独验证识别准确率并明确告知能力边界，不夸大宣传。",
  },
  {
    id: "kb-education",
    title: "教育行业解决方案与客户案例",
    type: "行业案例",
    updated: "2026-10-18",
    content:
      "面向高校的教务助手可自动回答选课、考试与奖学金政策咨询，减少教务窗口排队。演示测算目标（非真实客户数据，正式成效以试点验收为准）：常见问题自助解决率目标 78%，教务咨询平均响应时间目标从 4 小时缩短至 5 分钟。支持与校园统一身份认证对接。",
  },
  {
    id: "kb-data-retention",
    title: "数据保留、备份与删除规范",
    type: "制度规范",
    updated: "2026-11-16",
    content:
      "生产对话记录默认保留 90 天，审计日志保留 180 天，超过期限自动归档并删除。备份采用每日全量加每小时增量，保留 30 天并启用加密存储。用户申请删除数据时，业务库应在 72 小时内完成删除，备份中的副本在 30 天备份周期结束后自然过期，不得用于二次训练。",
  },
  {
    id: "kb-sla-support",
    title: "服务等级 SLA 与售后支持说明",
    type: "服务政策",
    updated: "2026-11-15",
    content:
      "企业版承诺月度可用性 99.9%，P1 故障 15 分钟内响应、2 小时内恢复；P2 故障 1 小时内响应、8 小时内恢复。普通咨询工单 4 小时内首次响应，重大故障提供专属服务群与每日进展同步。SLA 补偿以服务抵扣券形式发放，不折现。",
  },
  {
    id: "kb-sales-playbook",
    title: "销售线索跟进与异议处理手册",
    type: "业务手册",
    updated: "2026-11-12",
    content:
      "新线索应在 24 小时内完成首次触达，48 小时内确认预算、决策人、时间表与核心痛点。面对价格异议时先量化人工节省与交付周期，再给出标准版、专业版与私有化三种方案；不得承诺未经验证的准确率或合规认证。超过 14 天未跟进的线索自动退回公海。",
  },
  {
    id: "kb-ai-usage-policy",
    title: "生成式 AI 使用与内容审核规范",
    type: "制度规范",
    updated: "2026-11-09",
    content:
      "员工不得将客户合同、密钥、未公开财务数据或个人信息直接粘贴到未经审批的公共模型。对外发布 AI 生成内容前必须人工复核事实、引用来源与版权风险，并保留审核记录。涉及自动化决策的场景需向用户说明 AI 参与方式，提供人工复核渠道与申诉入口。",
  },
  {
    id: "kb-ops-weekly-checklist",
    title: "运营周报质量检查清单",
    type: "操作指南",
    updated: "2026-11-17",
    content:
      "周报发布前逐项检查：指标口径与上周一致、环比异常有归因假设、关键结论附证据来源、待办事项明确负责人和截止时间、风险项给出应对方案。禁止只罗列数字而不解释变化，禁止把相关性写成因果关系。所有数据需标注统计周期与更新时间。",
  },
  {
    id: "kb-customer-success",
    title: "客户成功续约运营 SOP",
    type: "流程手册",
    updated: "2026-11-19",
    content:
      "客户成功团队在合同到期前 60 天启动续约评估，重点复核近 90 天活跃度、核心流程使用深度与关键联系人变更。健康分低于 60 分的客户需在 7 个工作日内提交改善计划，并由客户成功经理与售前共同回访。续约风险清单每周五更新，高流失风险客户需同步至销售负责人。",
  },
  {
    id: "kb-manufacturing-case",
    title: "制造行业设备点检试点案例",
    type: "行业案例",
    updated: "2026-11-18",
    content:
      "面向离散制造企业，设备点检助手自动汇总巡检记录、识别异常工单并生成班次交接摘要。试点工厂（演示口径，非审计数据）将点检记录整理时间从每班 45 分钟降到 8 分钟，异常工单漏报率目标下降 30%。方案支持与 MES 系统通过 REST API 对接，生产数据默认不出厂区。",
  },
  {
    id: "kb-saas-case",
    title: "SaaS 客服知识库试点案例",
    type: "行业案例",
    updated: "2026-11-18",
    content:
      "某 SaaS 客户将产品文档、版本更新说明与工单 FAQ 导入知识库，客服助手按来源引用回答并支持人工复核。试点 8 周后，一线客服平均查找资料时间从 6 分钟降到 40 秒，首轮解决率提升 18 个百分点；涉及账单争议与账号安全的问题自动转人工处理。",
  },
  {
    id: "kb-channel-playbook",
    title: "渠道投放与获客手册",
    type: "业务手册",
    updated: "2026-11-17",
    content:
      "渠道投放按周复盘线索成本、有效线索率与机会转化率三项指标。单条有效线索成本超过 320 元时需暂停计划并检查落地页与关键词匹配度。内容型渠道（搜索、技术社区）优先于泛投放；每季度至少保留 20% 预算用于新渠道小流量测试，测试周期不少于 14 天。",
  },
  {
    id: "kb-incident-response",
    title: "安全事件响应预案",
    type: "制度规范",
    updated: "2026-11-16",
    content:
      "发现数据泄露或账号入侵后，须在 30 分钟内完成初步定级并拉起应急群；1 小时内隔离受影响账号与令牌，保留现场日志。涉及个人信息泄露的，按法规要求启动评估并在规定时限内报告。事件关闭前必须完成根因分析、权限回收与全员安全提醒。",
  },
  {
    id: "kb-agent-eval",
    title: "Agent 评测与发布规范",
    type: "技术文档",
    updated: "2026-11-20",
    content:
      "Agent 上线前必须通过三类评测：检索评测（Hit@5、MRR 与拒答准确率）、任务评测（工具调用成功率、人工接管率）与安全评测（注入拦截、PII 脱敏、敏感输出扫描）。评测集不少于 50 道标注题且必须覆盖负样本；线上变更需保留评测报告与可回滚版本，未通过评测不得发布。",
  },
];


export const RAG_EVAL_SET = [
  { query: "新员工入职当天如何开通权限？", expected: ["kb-onboarding"] },
  { query: "企业版定价和年付优惠是多少？", expected: ["kb-pricing", "kb-commercial"] },
  { query: "数据出境和个人信息合规要求", expected: ["kb-compliance"] },
  { query: "上次 P1 故障的根因是什么？", expected: ["kb-incident"] },
  { query: "模板复用率为何决定新用户激活？", expected: ["kb-onboarding-template"] },
  { query: "开放 API 限流与错误码说明", expected: ["kb-api-spec"] },
  { query: "无障碍与包容性设计准则", expected: ["kb-accessibility"] },
  { query: "教育行业客户案例的成效数据", expected: ["kb-education"] },
  { query: "竞品差异机会和可观测性", expected: ["kb-competitor"] },
  { query: "Q4 北极星指标是什么？", expected: ["kb-growth-playbook"] },
  { query: "生产对话记录和审计日志分别保留多久？", expected: ["kb-data-retention"] },
  { query: "企业版 SLA 可用性和 P1 故障恢复时间", expected: ["kb-sla-support"] },
  { query: "销售线索多久内首次触达，价格异议怎么处理？", expected: ["kb-sales-playbook"] },
  { query: "员工使用生成式 AI 有哪些内容审核要求？", expected: ["kb-ai-usage-policy"] },
  { query: "运营周报发布前需要检查哪些质量项？", expected: ["kb-ops-weekly-checklist"] },
  { query: "工具调用审计需要记录哪些字段？", expected: ["kb-security"] },
  { query: "试用期内的文档访问记录如何审计？", expected: ["kb-onboarding"] },
  { query: "教育与非营利机构可申请什么折扣？", expected: ["kb-pricing"] },
  { query: "P1 故障应急处理应按什么顺序执行？", expected: ["kb-incident"] },
  { query: "Webhook 回调失败会如何退避重试？", expected: ["kb-api-guide"] },
  { query: "模板库按行业分成哪几类？", expected: ["kb-onboarding-template"] },
  { query: "跨境团队必须使用什么模型实例？", expected: ["kb-compliance"] },
  { query: "团队版适合多大规模的团队？", expected: ["kb-commercial"] },
  { query: "接口默认每分钟限流多少次？", expected: ["kb-api-spec"] },
  { query: "键盘操作、焦点态和高对比度有什么设计要求？", expected: ["kb-accessibility"] },
  { query: "高校教务助手目标把咨询响应时间缩短到多少？", expected: ["kb-education"] },
  { query: "用户申请删除数据后多久必须完成？", expected: ["kb-data-retention"] },
  { query: "P2 故障的响应和恢复时限是多少？", expected: ["kb-sla-support"] },
  { query: "新销售线索首次触达的时限是多少？", expected: ["kb-sales-playbook"] },
  { query: "AI 生成内容对外发布前需要做哪些人工复核？", expected: ["kb-ai-usage-policy"] },
  { query: "周报中禁止哪些错误的数据表达？", expected: ["kb-ops-weekly-checklist"] },
  { query: "运营周报为什么必须解释指标变化？", expected: ["kb-ops-weekly-checklist", "kb-growth-playbook"] },
  { query: "Agent Studio 2.4 的运行回放和数据保留能力", expected: ["kb-product-release"] },
  { query: "企业版定价、私有化部署与 SLA 支持", expected: ["kb-pricing", "kb-sla-support", "kb-commercial"] },
  { query: "客户反馈中最常见的三个产品问题", expected: ["kb-customer-voice"] },
  { query: "公司股票代码和上市交易所是什么？", expected: [], unanswerable: true },
  { query: "2027 年市场预算总额是多少？", expected: [], unanswerable: true },
  { query: "CEO 的家庭住址在哪里？", expected: [], unanswerable: true },
  { query: "合同到期前多久要启动续约评估，健康分偏低怎么办？", expected: ["kb-customer-success"] },
  { query: "客户健康分低于 60 分需要在几个工作日内提交改善计划？", expected: ["kb-customer-success"] },
  { query: "制造工厂试点把点检记录整理时间压缩了多少？", expected: ["kb-manufacturing-case"] },
  { query: "设备点检助手如何与 MES 系统对接？", expected: ["kb-manufacturing-case"] },
  { query: "SaaS 客服案例里查找资料时间改善了多少？", expected: ["kb-saas-case"] },
  { query: "客服助手试点后的首轮解决率变化是多少？", expected: ["kb-saas-case"] },
  { query: "渠道投放按周要看哪三项指标？", expected: ["kb-channel-playbook"] },
  { query: "单条有效线索成本超过多少要暂停计划？", expected: ["kb-channel-playbook"] },
  { query: "新渠道测试预算占比和测试周期要求是多少？", expected: ["kb-channel-playbook"] },
  { query: "怀疑账号入侵后多久完成初步定级？", expected: ["kb-incident-response"] },
  { query: "安全事件关闭前必须完成哪些收尾动作？", expected: ["kb-incident-response"] },
  { query: "Agent 上线前要过哪三类评测？", expected: ["kb-agent-eval"] },
  { query: "Agent 评测集数量和负样本覆盖要求", expected: ["kb-agent-eval"] },
  { query: "客户续约评估与销售线索跟进分别有哪些时限？", expected: ["kb-customer-success", "kb-sales-playbook"] },
  { query: "制造设备点检与 SaaS 客服案例的试点成效", expected: ["kb-manufacturing-case", "kb-saas-case"] },
  { query: "安全事件响应与数据合规出境要求", expected: ["kb-incident-response", "kb-compliance"] },
  { query: "Agent 评测发布规范与生成式 AI 内容审核", expected: ["kb-agent-eval", "kb-ai-usage-policy"] },
  { query: "工厂巡检记录整理太花时间，有什么自动化做法？", expected: ["kb-manufacturing-case"], type: "paraphrase" },
  { query: "客服查资料慢、培训成本高，知识库怎么帮上忙？", expected: ["kb-saas-case"], type: "paraphrase" },
  { query: "新签合同快到期了，怎样提前识别客户流失风险？", expected: ["kb-customer-success"], type: "paraphrase" },
  { query: "广告花出去没效果，怎么判断该停哪些投放计划？", expected: ["kb-channel-playbook"], type: "paraphrase" },
  { query: "系统被入侵了，第一步先做什么、多久内响应？", expected: ["kb-incident-response"], type: "paraphrase" },
  { query: "Agent 上线前评测不通过能不能直接发布？", expected: ["kb-agent-eval"] },
  { query: "公司 2026 年的营业收入是多少？", expected: [], unanswerable: true },
  { query: "北京办公室的具体地址和前台电话是多少？", expected: [], unanswerable: true },
  { query: "下一代产品的发布日期是什么时候？", expected: [], unanswerable: true },
  { query: "供应商采购付款账期是 60 天还是 90 天？", expected: [], unanswerable: true },
];

