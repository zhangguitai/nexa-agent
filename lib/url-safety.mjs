/**
 * URL 导入安全工具：SSRF 防护校验与 HTML 正文抽取。
 * 仅允许 http/https 公网地址，拒绝本机、内网、链路本地与保留网段。
 */

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "metadata.google.internal",
  "metadata",
  "instance-data"
]);

/**
 * 判断 IPv4 是否属于私有/保留/回环地址。
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateIPv4(ip) {
  const parts = String(ip || "").split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

/**
 * 判断 IPv6 是否属于回环、唯一本地、链路本地、映射私有地址或未指定地址。
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateIPv6(ip) {
  const value = String(ip || "").toLowerCase().split("%")[0];
  if (!value) return true;
  if (value === "::" || value === "::1") return true;
  if (value.startsWith("fc") || value.startsWith("fd")) return true;
  if (value.startsWith("fe8") || value.startsWith("fe9") || value.startsWith("fea") || value.startsWith("feb")) {
    return true;
  }
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  const hexMapped = value.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (hexMapped) {
    const high = parseInt(hexMapped[1], 16);
    const low = parseInt(hexMapped[2], 16);
    return isPrivateIPv4(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
  }
  return false;
}

/**
 * 判断解析后的 IP 地址是否禁止访问。
 * @param {string} ip
 * @returns {boolean}
 */
export function isPrivateAddress(ip) {
  const value = String(ip || "").trim();
  if (!value) return true;
  if (value.includes(":")) return isPrivateIPv6(value);
  return isPrivateIPv4(value);
}

/**
 * 校验外部 URL：仅允许公网 http/https，禁止凭据、非标准端口与内网主机名/IP。
 * @param {string} raw
 * @returns {{ok:boolean, url?:URL, error?:string}}
 */
export function validateExternalUrl(raw) {
  let url;
  try {
    url = new URL(String(raw || "").trim());
  } catch {
    return { ok: false, error: "URL 格式无效" };
  }
  if (!["http:", "https:"].includes(url.protocol)) {
    return { ok: false, error: "仅支持 http / https 链接" };
  }
  if (url.username || url.password) {
    return { ok: false, error: "URL 不允许包含凭据信息" };
  }
  if (url.port && !["80", "443"].includes(url.port)) {
    return { ok: false, error: "仅允许 80 / 443 标准端口" };
  }
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) return { ok: false, error: "缺少主机名" };
  if (BLOCKED_HOSTNAMES.has(host) || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return { ok: false, error: "不允许访问本机或内网主机" };
  }
  const ipCandidate = host.startsWith("[") && host.endsWith("]") ? host.slice(1, -1) : host;
  if (/^[\d.]+$/.test(ipCandidate) || ipCandidate.includes(":")) {
    if (isPrivateAddress(ipCandidate)) return { ok: false, error: "不允许访问内网或保留 IP 地址" };
  }
  return { ok: true, url };
}

function decodeEntities(text) {
  return String(text || "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)));
}

/**
 * 从 HTML 中抽取标题与可读正文：移除脚本/样式/导航等噪声，保留段落换行。
 * @param {string} html
 * @returns {{title:string, text:string}}
 */
export function htmlToReadableText(html) {
  const source = String(html || "");
  const titleMatch = source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeEntities(String(titleMatch?.[1] || "").replace(/\s+/g, " ").trim()).slice(0, 120);
  let body = source
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe|nav|footer|header|form)[^>]*>[\s\S]*?<\/\1>/gi, " ");
  body = body
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)[^>]*>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n- ")
    .replace(/<[^>]+>/g, " ");
  body = decodeEntities(body)
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/\n\s*\n+/g, "\n\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
  return { title, text: body };
}
