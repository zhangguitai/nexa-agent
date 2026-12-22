/**
 * NEXA 可验证证据包（Evidence Bundle）
 * ---------------------------------------------------------------------------
 * 把一次 Agent 交付的输入、输出、来源、核验、安全与策略上下文封装为
 * 可离线复核的 JSON：对规范化后的全部载荷计算 SHA-256 封存哈希。
 * 任何字段被篡改（包括输出正文、来源片段或核验结论）都会使校验失败。
 */
import { createHash } from "node:crypto";

/**
 * 稳定序列化：对象键按字典序排序，保证跨进程/跨平台哈希一致。
 * @param {unknown} value
 * @returns {string}
 */
export function canonicalize(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value ?? null);
  if (Array.isArray(value)) {
    return "[" + value.map((item) => (item === undefined ? "null" : canonicalize(item))).join(",") + "]";
  }
  const record = /** @type {Record<string, unknown>} */ (value);
  const keys = Object.keys(record)
    .filter((key) => record[key] !== undefined && typeof record[key] !== "function")
    .sort();
  return "{" + keys.map((key) => JSON.stringify(key) + ":" + canonicalize(record[key])).join(",") + "}";
}

/**
 * @param {string} input
 * @returns {string}
 */
export function sha256Hex(input) {
  return createHash("sha256").update(String(input ?? ""), "utf8").digest("hex");
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function hashObject(value) {
  return sha256Hex(canonicalize(value));
}

/**
 * 生成证据包并写入封存哈希。
 * @param {{
 *   question?: string, answer?: string, mode?: string, model?: string,
 *   sources?: Array<{id?:string,title?:string,type?:string,score?:number,snippet?:string,content?:string}>,
 *   grounding?: object|null, safety?: object|null, review?: object|null,
 *   promptVersion?: string, systemPrompt?: string, toolPolicyManifest?: unknown,
 *   traces?: Array<{label?:string,name?:string,status?:string,detail?:string}>
 * }} input
 */
export function createEvidenceBundle(input = {}) {
  const answer = String(input.answer || "");
  const sources = (Array.isArray(input.sources) ? input.sources : []).map((item) => {
    const snippet = String(item.snippet || item.content || "").slice(0, 400);
    return {
      id: String(item.id || ""),
      title: String(item.title || ""),
      type: String(item.type || ""),
      score: Number(item.score) || 0,
      snippet,
      snippetSha256: sha256Hex(snippet)
    };
  });
  const createdAt = new Date().toISOString();
  const bundle = {
    schema: "nexa-evidence-bundle/2.0",
    id: "EV-" + createdAt.replace(/[-:.TZ]/g, "").slice(0, 14) + "-" + Math.random().toString(36).slice(2, 6).toUpperCase(),
    createdAt,
    mode: input.mode || "demo",
    model: input.model || "local-demo",
    question: String(input.question || "").slice(0, 4000),
    answer: { text: answer, chars: answer.length, sha256: sha256Hex(answer) },
    sources,
    grounding: input.grounding || null,
    safety: input.safety || null,
    review: input.review || null,
    prompt: { version: String(input.promptVersion || ""), sha256: sha256Hex(input.systemPrompt || "") },
    policy: { version: "tool-policy/1.0", sha256: hashObject(input.toolPolicyManifest || null) },
    traces: (Array.isArray(input.traces) ? input.traces : []).slice(0, 40).map((trace) => ({
      label: String(trace?.label || trace?.name || ""),
      status: String(trace?.status || "done"),
      detail: String(trace?.detail || "").slice(0, 200)
    })),
    manifest: {
      algorithm: "SHA-256",
      canonicalization: "sorted-key-json",
      itemCount: 2 + sources.length + (input.grounding ? 1 : 0),
      note: "证据包对全部载荷计算封存哈希；任一字段被修改都会导致校验失败"
    }
  };
  return { ...bundle, seal: hashObject(bundle) };
}

/**
 * 校验证据包完整性：封存哈希、回答哈希、来源哈希与 Schema。
 * @param {any} bundle
 */
export function verifyEvidenceBundle(bundle) {
  if (!bundle || typeof bundle !== "object") {
    return { ok: false, valid: false, checks: [], error: "证据包格式无效" };
  }
  const { seal, ...rest } = bundle;
  const computedSeal = hashObject(rest);
  const sealOk = typeof seal === "string" && seal.length === 64 && seal === computedSeal;
  const answerText = String(bundle.answer?.text || "");
  const answerOk = bundle.answer?.sha256 === sha256Hex(answerText) && Number(bundle.answer?.chars) === answerText.length;
  const sources = Array.isArray(bundle.sources) ? bundle.sources : [];
  const sourcesOk = sources.every((item) => item?.snippetSha256 === sha256Hex(String(item?.snippet || "")));
  const schemaOk = bundle.schema === "nexa-evidence-bundle/2.0" && Boolean(bundle.id) && Boolean(bundle.createdAt);
  const checks = [
    { name: "schema", label: "证据包结构", ok: schemaOk, detail: schemaOk ? "nexa-evidence-bundle/2.0" : "Schema 不匹配" },
    { name: "seal", label: "封存哈希", ok: sealOk, detail: sealOk ? "封存哈希与载荷一致" : "封存哈希不一致：载荷可能被修改" },
    {
      name: "answer",
      label: "回答完整性",
      ok: answerOk,
      detail: answerOk ? `回答 ${answerText.length} 字与哈希一致` : "回答正文或字数与哈希不一致"
    },
    {
      name: "sources",
      label: "来源完整性",
      ok: sourcesOk,
      detail: sourcesOk ? `${sources.length} 条来源片段哈希一致` : "来源片段与哈希不一致"
    }
  ];
  return {
    ok: true,
    valid: checks.every((check) => check.ok),
    checks,
    seal: String(seal || ""),
    computedSeal,
    schema: bundle.schema || "",
    verifiedAt: new Date().toISOString()
  };
}
