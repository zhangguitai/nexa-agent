/**
 * NEXA Tool Policy Engine
 * ---------------------------------------------------------------------------
 * 对模型发起的每一次 Function Calling 做服务端二次校验：
 *  1. 工具白名单：未知工具直接拒绝；
 *  2. 参数 Schema：类型、枚举、长度、范围校验并丢弃未声明字段；
 *  3. 风险分级：只读低风险直接执行，外部副作用写操作进入人工审批；
 *  4. 审计摘要：为轨迹、日志和 UI 提供统一的决策说明。
 *
 * 该模块不依赖网络或第三方库，本地演示模式与真实 LLM 模式共用同一策略。
 */

/**
 * @typedef {{type:string, required?:boolean, default?:unknown, maxLength?:number, min?:number, max?:number, values?:string[]}} FieldSpec
 */

/** @type {Record<string, (...args: any[]) => FieldSpec>} */
const FIELD = {
  string: (maxLength = 1000, extra = {}) => ({ type: "string", maxLength, ...extra }),
  integer: (min = 0, max = 1000, extra = {}) => ({ type: "integer", min, max, ...extra }),
  object: (extra = {}) => ({ type: "object", ...extra }),
  enum: (values, extra = {}) => ({ type: "enum", values, ...extra })
};

/** @type {Record<string, {label:string, category:string, riskLevel:string, sideEffect:string, requiresApproval:boolean, description:string, auditFields:string[], fields:Record<string, FieldSpec>}>} */
const POLICIES = {
  search_knowledge: {
    label: "知识库检索",
    category: "knowledge",
    riskLevel: "low",
    sideEffect: "read",
    requiresApproval: false,
    description: "检索企业知识库并返回带来源与分数的证据块。",
    auditFields: ["query", "limit"],
    fields: {
      query: FIELD.string(1000, { required: true }),
      limit: FIELD.integer(1, 5, { default: 3 })
    }
  },
  get_project_metrics: {
    label: "业务指标读取",
    category: "analytics",
    riskLevel: "low",
    sideEffect: "read",
    requiresApproval: false,
    description: "读取活跃、激活、留存与渠道指标，不允许修改业务数据。",
    auditFields: ["scope"],
    fields: {
      scope: FIELD.enum(["product", "growth"], { default: "product" })
    }
  },
  funnel_compare: {
    label: "漏斗阶段对比",
    category: "analytics",
    riskLevel: "low",
    sideEffect: "read",
    requiresApproval: false,
    description: "对比产品与增长漏斗的核心转化阶段。",
    auditFields: ["scope"],
    fields: {
      scope: FIELD.enum(["product", "growth"], { default: "product" })
    }
  },
  kb_read: {
    label: "知识原文读取",
    category: "knowledge",
    riskLevel: "low",
    sideEffect: "read",
    requiresApproval: false,
    description: "按文档 ID 或标题读取完整正文，用于引用核验。",
    auditFields: ["id"],
    fields: {
      id: FIELD.string(120, { required: true })
    }
  },
  multimodal_analyze: {
    label: "图像特征分析",
    category: "multimodal",
    riskLevel: "low",
    sideEffect: "read",
    requiresApproval: false,
    description: "基于前端提取的像素特征执行可解释视觉分析。",
    auditFields: ["hint"],
    fields: {
      features: FIELD.object({ required: true }),
      hint: FIELD.string(500, { default: "" })
    }
  },
  create_follow_up: {
    label: "创建后续任务",
    category: "collaboration",
    riskLevel: "medium",
    sideEffect: "write",
    requiresApproval: true,
    description: "写入任务中心并进入人工审核，不会直接标记为完成。",
    auditFields: ["title", "owner", "due"],
    fields: {
      title: FIELD.string(120, { required: true }),
      owner: FIELD.string(40, { default: "林默" }),
      due: FIELD.string(40, { default: "待确认" }),
      description: FIELD.string(500, { default: "" })
    }
  },
  send_notification: {
    label: "协作渠道通知",
    category: "collaboration",
    riskLevel: "high",
    sideEffect: "external",
    requiresApproval: true,
    description: "外部副作用操作，只生成待审批草稿，人工确认前绝不发送。",
    auditFields: ["channel", "summary"],
    fields: {
      channel: FIELD.enum(["feishu", "wecom", "email"], { required: true }),
      summary: FIELD.string(2000, { required: true })
    }
  }
};

const ALIASES = {
  kb_search: "search_knowledge",
  metrics_query: "get_project_metrics",
  approval_create: "create_follow_up",
  notify_send: "send_notification"
};

function validateField(key, spec, rawValue, errors) {
  if (rawValue === undefined || rawValue === null || rawValue === "") {
    if (spec.required) errors.push(`${key} 为必填参数`);
    return spec.default;
  }

  if (spec.type === "string") {
    if (typeof rawValue !== "string") {
      errors.push(`${key} 必须是字符串`);
      return undefined;
    }
    const value = rawValue.trim();
    if (!value && spec.required) errors.push(`${key} 不能为空`);
    if (spec.maxLength && value.length > spec.maxLength) {
      errors.push(`${key} 超过最大长度 ${spec.maxLength}`);
    }
    return value.slice(0, spec.maxLength || value.length);
  }

  if (spec.type === "integer") {
    const value = Number(rawValue);
    if (!Number.isFinite(value)) {
      errors.push(`${key} 必须是数字`);
      return undefined;
    }
    const integer = Math.trunc(value);
    if (integer < spec.min || integer > spec.max) {
      errors.push(`${key} 必须在 ${spec.min}-${spec.max} 之间`);
    }
    return Math.max(spec.min, Math.min(spec.max, integer));
  }

  if (spec.type === "enum") {
    const value = String(rawValue);
    if (!spec.values.includes(value)) {
      errors.push(`${key} 只能是 ${spec.values.join(" / ")}`);
      return spec.default;
    }
    return value;
  }

  if (spec.type === "object") {
    if (!rawValue || typeof rawValue !== "object" || Array.isArray(rawValue)) {
      errors.push(`${key} 必须是对象`);
      return undefined;
    }
    return rawValue;
  }

  return rawValue;
}

/**
 * 校验并规范化一次工具调用。
 * @param {string} name
 * @param {unknown} input
 */
export function enforceToolPolicy(name, input) {
  const rawName = String(name || "").trim();
  const canonical = ALIASES[rawName] || rawName;
  const policy = POLICIES[canonical];
  if (!policy) {
    return {
      allowed: false,
      decision: "deny",
      name: rawName,
      canonical,
      args: {},
      errors: [`未知工具：${rawName || "(empty)"}`],
      warnings: [],
      publicPolicy: {
        canonical,
        label: "未注册工具",
        category: "unknown",
        riskLevel: "high",
        sideEffect: "none",
        requiresApproval: true,
        decision: "deny",
        summary: "工具白名单拒绝：未注册工具不可执行"
      }
    };
  }

  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const errors = [];
  const args = {};
  for (const [key, spec] of Object.entries(policy.fields)) {
    const value = validateField(key, spec, source[key], errors);
    if (value !== undefined) args[key] = value;
  }
  const extraKeys = Object.keys(source).filter((key) => !(key in policy.fields));
  const warnings = extraKeys.length ? [`已忽略未声明参数：${extraKeys.join("、")}`] : [];
  const allowed = errors.length === 0;
  const decision = !allowed ? "deny" : policy.requiresApproval ? "require_approval" : "allow";
  const riskLabel = { low: "低风险", medium: "中风险", high: "高风险" }[policy.riskLevel] || policy.riskLevel;
  const sideLabel = { read: "只读", write: "写操作", external: "外部副作用", none: "无" }[policy.sideEffect] || policy.sideEffect;
  const decisionLabel =
    decision === "allow" ? "允许执行" : decision === "require_approval" ? "人工审批后执行" : "拒绝执行";

  return {
    allowed,
    decision,
    name: rawName,
    canonical,
    args,
    errors,
    warnings,
    publicPolicy: {
      canonical,
      label: policy.label,
      category: policy.category,
      riskLevel: policy.riskLevel,
      sideEffect: policy.sideEffect,
      requiresApproval: policy.requiresApproval,
      decision,
      schemaValidated: allowed,
      ignoredKeys: extraKeys,
      summary: `${policy.label} · ${sideLabel} · ${riskLabel} · ${decisionLabel}`
    }
  };
}

/**
 * 给工具连接 UI 与 /api/health 使用的策略清单（不含内部别名）。
 */
export function toolPolicyManifest() {
  return Object.entries(POLICIES).map(([id, policy]) => ({
    id,
    label: policy.label,
    category: policy.category,
    riskLevel: policy.riskLevel,
    sideEffect: policy.sideEffect,
    requiresApproval: policy.requiresApproval,
    description: policy.description,
    auditFields: policy.auditFields,
    schema: Object.fromEntries(
      Object.entries(policy.fields).map(([key, spec]) => [
        key,
        {
          type: spec.type,
          required: Boolean(spec.required),
          ...(spec.default !== undefined ? { default: spec.default } : {}),
          ...(spec.values ? { enum: spec.values } : {}),
          ...(spec.min !== undefined ? { min: spec.min, max: spec.max } : {}),
          ...(spec.maxLength ? { maxLength: spec.maxLength } : {})
        }
      ])
    )
  }));
}

export function getToolPolicy(id) {
  const canonical = ALIASES[id] || id;
  return POLICIES[canonical] || null;
}
