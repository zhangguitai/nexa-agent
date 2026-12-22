import { useEffect, useState } from "react";
import { getModelConfig, saveModelConfig } from "../services/api";
import { useToastStore } from "../store/useToastStore";
import type { ModelConfigView } from "../types";
import { Icon } from "./Icon";

interface ModelConfigModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: () => void;
}

interface ModelPreset {
  baseUrl: string;
  model: string;
  vision: string;
  embedding: string;
}

const PRESETS: Record<string, ModelPreset> = {
  openai: {
    baseUrl: "https://api.openai.com/v1",
    model: "gpt-4.1-mini",
    vision: "gpt-4o",
    embedding: "text-embedding-3-small",
  },
  deepseek: {
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat",
    vision: "",
    embedding: "",
  },
  zhipu: {
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4.5",
    vision: "glm-4.5v",
    embedding: "embedding-3",
  },
  qwen: {
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
    vision: "qwen-vl-max",
    embedding: "text-embedding-v3",
  },
  moonshot: {
    baseUrl: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
    vision: "",
    embedding: "",
  },
  custom: { baseUrl: "", model: "", vision: "", embedding: "" },
};

const EMPTY_CONFIG: ModelConfigView = {
  configured: false,
  baseUrl: "https://api.openai.com/v1",
  model: "gpt-4.1-mini",
  visionModel: "",
  embeddingModel: "",
  embeddingsConfigured: false,
  retrievalMode: "bm25+tfidf-hybrid",
  keyMasked: "",
};

export function ModelConfigModal({ open, onClose, onSaved }: ModelConfigModalProps) {
  const pushToast = useToastStore((state) => state.push);
  const [config, setConfig] = useState<ModelConfigView>(EMPTY_CONFIG);
  const [presetKey, setPresetKey] = useState("openai");
  const [baseUrl, setBaseUrl] = useState(EMPTY_CONFIG.baseUrl);
  const [model, setModel] = useState(EMPTY_CONFIG.model);
  const [visionModel, setVisionModel] = useState("");
  const [embeddingModel, setEmbeddingModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    getModelConfig()
      .then((data) => {
        if (!alive) return;
        const next = { ...EMPTY_CONFIG, ...data };
        setConfig(next);
        setBaseUrl(next.baseUrl);
        setModel(next.model);
        setVisionModel(next.visionModel);
        setEmbeddingModel(next.embeddingModel);
        setApiKey("");
      })
      .catch(() => {
        if (alive) pushToast("读取配置失败", "请确认服务已启动", "warning");
      });
    return () => {
      alive = false;
    };
  }, [open, pushToast]);

  if (!open) return null;

  const applyPreset = (key: string) => {
    setPresetKey(key);
    const preset = PRESETS[key];
    if (!preset) return;
    if (preset.baseUrl) setBaseUrl(preset.baseUrl);
    if (preset.model) setModel(preset.model);
    setVisionModel(preset.vision);
    setEmbeddingModel(preset.embedding);
  };

  const save = async (clearKey = false) => {
    setBusy(true);
    try {
      const payload: {
        baseUrl: string;
        model: string;
        visionModel: string;
        embeddingModel: string;
        apiKey?: string;
      } = {
        baseUrl: baseUrl || PRESETS[presetKey]?.baseUrl || "",
        model: model || PRESETS[presetKey]?.model || "",
        visionModel,
        embeddingModel,
      };
      if (clearKey) payload.apiKey = "";
      else if (apiKey.trim()) payload.apiKey = apiKey.trim();
      else if (!config.configured) {
        pushToast("需要 API Key", "请填入密钥，或保留演示模式直接关闭窗口", "warning");
        return;
      }
      const data = await saveModelConfig(payload);
      pushToast(
        data.configured ? "真实模型已启用" : "已切回演示模式",
        data.configured
          ? data.model + (data.embeddingsConfigured ? " · Embedding 检索已启用" : " · 本地混合检索")
          : "密钥已清除",
        "success",
      );
      onSaved?.();
      onClose();
    } catch (error) {
      pushToast("保存失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="command-overlay"
      role="presentation"
      onClick={(event) => event.target === event.currentTarget && onClose()}
    >
      <div className="model-config-dialog" role="dialog" aria-modal="true" aria-label="模型配置">
        <div className="popover-head">
          <div>
            <strong>模型配置</strong>
            <span>运行时切换真实大模型与混合检索 Embedding，无需重启</span>
          </div>
          <button className="text-button" type="button" onClick={onClose}>
            关闭
          </button>
        </div>
        <div className="model-config-body">
          <div className={"model-mode-banner" + (config.configured ? " active" : "")}>
            <Icon name="info" size={18} />
            <span>
              {config.configured
                ? "真实模型已启用 · " +
                  config.model +
                  (config.embeddingsConfigured
                    ? " · " + config.embeddingModel + " 向量检索"
                    : " · 本地 BM25/TF-IDF 混合检索")
                : "当前为本地演示模式，填入密钥后即时切换真实模型。"}
            </span>
          </div>
          <label className="config-field">
            <span>服务商预设</span>
            <select value={presetKey} onChange={(event) => applyPreset(event.target.value)}>
              <option value="openai">OpenAI 兼容</option>
              <option value="deepseek">DeepSeek</option>
              <option value="zhipu">智谱 GLM</option>
              <option value="qwen">通义千问</option>
              <option value="moonshot">Moonshot</option>
              <option value="custom">自定义</option>
            </select>
          </label>
          <label className="config-field">
            <span>API Base URL</span>
            <input
              type="text"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://api.openai.com/v1"
            />
          </label>
          <label className="config-field">
            <span>文本模型</span>
            <input
              type="text"
              value={model}
              onChange={(event) => setModel(event.target.value)}
              placeholder="gpt-4.1-mini"
            />
          </label>
          <label className="config-field">
            <span>视觉模型（可选）</span>
            <input
              type="text"
              value={visionModel}
              onChange={(event) => setVisionModel(event.target.value)}
              placeholder="留空则与文本模型相同"
            />
          </label>
          <label className="config-field">
            <span>Embedding 模型（可选）</span>
            <input
              type="text"
              value={embeddingModel}
              onChange={(event) => setEmbeddingModel(event.target.value)}
              placeholder="留空则使用本地 BM25 + TF-IDF + 192 维字符向量混合检索"
            />
          </label>
          <label className="config-field">
            <span>API Key</span>
            <input
              type="password"
              value={apiKey}
              onChange={(event) => setApiKey(event.target.value)}
              placeholder="sk-...（仅存服务端内存，不写入源码）"
            />
          </label>
          <div className="model-config-actions">
            <button className="secondary-button" type="button" disabled={busy} onClick={() => save(true)}>
              清除密钥
            </button>
            <button className="primary-button" type="button" disabled={busy} onClick={() => save(false)}>
              <Icon name="check" size={16} />
              {busy ? "保存中…" : "保存并启用"}
            </button>
          </div>
          <p className="model-config-note">
            密钥仅保存在服务端内存中，不会写入源码或返回浏览器；服务重启后需重新配置，或写入 .env 持久化。
          </p>
        </div>
      </div>
    </div>
  );
}
