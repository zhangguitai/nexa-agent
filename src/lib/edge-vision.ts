import type { EdgeVisionResult } from "../types";

// 端侧可选增强：按需动态加载 Transformers.js，在浏览器内完成图像分类，图片不上传。
// 离线或 CDN 不可达时调用方回退到本地像素分析，不影响主链路。
const TRANSFORMERS_CDN = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5";
const MODEL_ID = "Xenova/vit-base-patch16-224";

type Classifier = (
  input: string,
  options?: { topk?: number },
) => Promise<Array<{ label: string; score: number }>>;

interface TransformersModule {
  pipeline: (
    task: string,
    model: string,
    options?: Record<string, unknown>,
  ) => Promise<Classifier>;
  env?: { allowLocalModels?: boolean; useBrowserCache?: boolean };
}

interface ClassifierBundle {
  classifier: Classifier;
  runtime: "WebGPU" | "WASM";
}

let classifierPromise: Promise<ClassifierBundle> | null = null;

function hasWebGPU(): boolean {
  return (
    typeof navigator !== "undefined" &&
    "gpu" in navigator &&
    Boolean((navigator as Navigator & { gpu?: unknown }).gpu)
  );
}

async function loadClassifier(): Promise<ClassifierBundle> {
  if (!classifierPromise) {
    classifierPromise = (async () => {
      const module = (await import(/* @vite-ignore */ TRANSFORMERS_CDN)) as TransformersModule;
      if (module.env) {
        module.env.allowLocalModels = false;
        module.env.useBrowserCache = true;
      }
      // 优先使用 WebGPU 量化推理；设备或驱动不支持时回退 WASM，保证端侧能力可用。
      if (hasWebGPU()) {
        try {
          const classifier = await module.pipeline("image-classification", MODEL_ID, {
            device: "webgpu",
            dtype: "q8",
          });
          return { classifier, runtime: "WebGPU" as const };
        } catch {
          // Fall through to WASM.
        }
      }
      const classifier = await module.pipeline("image-classification", MODEL_ID, {
        device: "wasm",
        dtype: "q8",
      });
      return { classifier, runtime: "WASM" as const };
    })();
  }
  return classifierPromise;
}

export async function classifyImageEdge(dataUrl: string): Promise<EdgeVisionResult> {
  const started = performance.now();
  const timeout = new Promise<never>((_, reject) => {
    window.setTimeout(() => reject(new Error("端侧模型加载超时")), 25_000);
  });
  try {
    const bundle = await Promise.race([loadClassifier(), timeout]);
    const raw = await Promise.race([bundle.classifier(dataUrl, { topk: 5 }), timeout]);
    const labels = (Array.isArray(raw) ? raw : [])
      .map((item) => ({
        label: String(item?.label || "").trim(),
        score: Number(item?.score) || 0,
      }))
      .filter((item) => item.label && item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
    if (!labels.length) throw new Error("端侧模型未返回有效标签");
    return {
      label: labels[0].label,
      score: labels[0].score,
      labels,
      model: MODEL_ID,
      latencyMs: Math.round(performance.now() - started),
      runtime: bundle.runtime,
    };
  } catch (error) {
    classifierPromise = null;
    throw error;
  }
}
