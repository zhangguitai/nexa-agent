import { useState, type ChangeEvent } from "react";
import { analyzeImage, fuseMultimodal, transcribeAudio } from "../services/api";
import { classifyImageEdge } from "../lib/edge-vision";
import {
  extractPixelFeatures,
  extractVideoFrames,
  makeSampleImage,
  readFileAsDataUrl,
  type SampleKind,
} from "../lib/pixel";
import { useToastStore } from "../store/useToastStore";
import type {
  AudioTranscription,
  EdgeVisionResult,
  MultimodalFusionResult,
  VideoFrameResult,
  VisionAnalysis,
} from "../types";
import { Icon } from "../components/Icon";
import { PageHeader } from "../components/PageHeader";
import { StatusBadge } from "../components/StatusBadge";

const SAMPLES: Array<{ kind: SampleKind; label: string; hint: string }> = [
  { kind: "chart", label: "数据图表示例", hint: "数据图表" },
  { kind: "receipt", label: "票据文档示例", hint: "票据文档" },
  { kind: "ui", label: "界面截图示例", hint: "界面截图" },
];

export function MultimodalView() {
  const pushToast = useToastStore((state) => state.push);
  const [fileName, setFileName] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  const [analysis, setAnalysis] = useState<VisionAnalysis | null>(null);
  const [visionLoading, setVisionLoading] = useState(false);
  const [edgeResult, setEdgeResult] = useState<EdgeVisionResult | null>(null);
  const [edgeLoading, setEdgeLoading] = useState(false);

  const [videoName, setVideoName] = useState("");
  const [videoLoading, setVideoLoading] = useState(false);
  const [videoMeta, setVideoMeta] = useState<{ duration: number; width: number; height: number } | null>(
    null,
  );
  const [videoFrames, setVideoFrames] = useState<VideoFrameResult[]>([]);
  const [videoSummary, setVideoSummary] = useState<{
    scene: string;
    insights: string[];
    pipeline: string[];
  } | null>(null);

  const [speechText, setSpeechText] = useState("欢迎使用 NEXA 多模态创作台，图像、视频与语音能力已就绪。");
  const [audioName, setAudioName] = useState("");
  const [audioLoading, setAudioLoading] = useState(false);
  const [audioResult, setAudioResult] = useState<AudioTranscription | null>(null);
  const [fusionQuestion, setFusionQuestion] = useState(
    "请综合图像、视频与语音证据，输出结论、风险和下一步。",
  );
  const [fusionLoading, setFusionLoading] = useState(false);
  const [fusionResult, setFusionResult] = useState<MultimodalFusionResult | null>(null);

  const analyzeData = async (name: string, size: number, dataUrl: string, hint?: string) => {
    const features = await extractPixelFeatures(dataUrl);
    const result = await analyzeImage({ name, size, hint, dataUrl, features });
    return result;
  };

  const handleImageFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setVisionLoading(true);
    setAnalysis(null);
    setEdgeResult(null);
    setFileName(file.name);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setPreviewUrl(dataUrl);
      const result = await analyzeData(file.name, file.size, dataUrl);
      setAnalysis(result);
      pushToast(
        "图像分析完成",
        "分析来源：" + (result.mode === "model-vision" ? "视觉模型推理" : "端侧真实像素特征"),
        "success",
      );
    } catch (error) {
      pushToast("图像分析失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setVisionLoading(false);
      event.target.value = "";
    }
  };

  const analyzeSample = async (sample: (typeof SAMPLES)[number]) => {
    setVisionLoading(true);
    setAnalysis(null);
    setEdgeResult(null);
    setFileName(sample.label);
    try {
      const generated = makeSampleImage(sample.kind);
      setPreviewUrl(generated.dataUrl);
      const result = await analyzeData(sample.label, generated.size, generated.dataUrl, sample.hint);
      setAnalysis(result);
      pushToast("示例分析完成", "Canvas 生成真实合成图后再做像素分析", "success");
    } catch (error) {
      pushToast("示例分析失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setVisionLoading(false);
    }
  };

  const handleVideoFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setVideoLoading(true);
    setVideoFrames([]);
    setVideoSummary(null);
    setVideoName(file.name);
    try {
      const extraction = await extractVideoFrames(file, 3);
      setVideoMeta({
        duration: Number(extraction.duration.toFixed(1)),
        width: extraction.width,
        height: extraction.height,
      });
      const analyzed: VideoFrameResult[] = [];
      for (const frame of extraction.frames) {
        try {
          const result = await analyzeData("video-frame-" + frame.time, 0, frame.dataUrl, "视频关键帧");
          analyzed.push({ ...frame, analysis: result });
        } catch {
          analyzed.push({ ...frame });
        }
      }
      setVideoFrames(analyzed);
      const first = analyzed.find((frame) => frame.analysis)?.analysis;
      setVideoSummary({
        scene: first?.scene || "视频画面",
        insights: [
          "已完成 " + analyzed.length + " 个关键帧端侧抽帧与逐帧视觉分析，原视频不上传服务端。",
          ...(first?.insights || []).slice(0, 3),
          "视频信息：" +
            extraction.duration.toFixed(1) +
            " 秒 · " +
            extraction.width +
            "×" +
            extraction.height,
        ],
        pipeline: ["视频解码", "时间点抽帧", "像素特征提取", "逐帧场景分类", "跨帧汇总"],
      });
      pushToast("视频分析完成", "已抽取 " + analyzed.length + " 帧并逐帧分析", "success");
    } catch (error) {
      pushToast("视频分析失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setVideoLoading(false);
      event.target.value = "";
    }
  };

  const handleAudioFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      pushToast("音频文件过大", "请选择 4MB 以内的 wav、mp3、webm 或 m4a 文件", "warning");
      event.target.value = "";
      return;
    }
    setAudioLoading(true);
    setAudioResult(null);
    setAudioName(file.name);
    try {
      const dataUrl = await readFileAsDataUrl(file);
      const result = await transcribeAudio({ name: file.name, dataUrl, language: "zh" });
      setAudioResult(result);
      pushToast(
        result.mode === "model-asr" ? "真实语音识别完成" : "已校验 ASR 适配器",
        result.note,
        result.mode === "model-asr" ? "success" : "neutral",
      );
    } catch (error) {
      pushToast("语音识别失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setAudioLoading(false);
      event.target.value = "";
    }
  };

  const runEdgeVision = async () => {
    if (!previewUrl) {
      pushToast("暂无可分析图片", "请先选择图片或示例图", "warning");
      return;
    }
    setEdgeLoading(true);
    try {
      const result = await classifyImageEdge(previewUrl);
      setEdgeResult(result);
      pushToast(
        "端侧模型推理完成",
        `${result.label} · ${Math.round(result.score * 100)}% · ${result.runtime} · ${result.latencyMs}ms`,
        "success",
      );
    } catch (error) {
      setEdgeResult(null);
      pushToast(
        "端侧模型暂不可用",
        "已保留本地像素分析结果：" + (error instanceof Error ? error.message : "未知错误"),
        "neutral",
      );
    } finally {
      setEdgeLoading(false);
    }
  };

  const runFusion = async () => {
    if (!analysis && !videoSummary && !audioResult?.text) {
      pushToast("暂无可融合模态", "请先完成图像、视频或真实语音识别中的至少一项", "warning");
      return;
    }
    setFusionLoading(true);
    try {
      const result = await fuseMultimodal({
        image: analysis,
        video: videoSummary
          ? {
              scene: videoSummary.scene,
              frames: videoFrames.length,
              insights: videoSummary.insights,
              mode: "local-frames",
            }
          : null,
        audio: audioResult?.text ? { text: audioResult.text, mode: audioResult.mode, confidence: 0.9 } : null,
        question: fusionQuestion,
      });
      setFusionResult(result);
      pushToast(
        "多模态融合完成",
        result.mode === "llm-fusion"
          ? "已调用融合模型并完成输出安全审查"
          : "本地可解释融合完成，已标注能力边界",
        "success",
      );
    } catch (error) {
      pushToast("融合失败", error instanceof Error ? error.message : "未知错误", "warning");
    } finally {
      setFusionLoading(false);
    }
  };

  const speak = () => {
    if (!("speechSynthesis" in window)) {
      pushToast("语音合成不可用", "当前浏览器不支持 SpeechSynthesis", "warning");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(speechText);
    utterance.lang = "zh-CN";
    window.speechSynthesis.speak(utterance);
    pushToast("开始朗读", "Web Speech API 正在合成语音", "neutral");
  };

  return (
    <div className="view cap-view multimodal-view">
      <PageHeader
        eyebrow="MULTIMODAL STUDIO"
        title="多模态创作台"
        subtitle={
          <>
            融合 <strong>图像像素分析、视频抽帧与语音合成</strong>，在端侧处理敏感媒体输入。
          </>
        }
        actions={
          <span className="engine-pill">
            <Icon name="sparkles" size={15} /> Vision + Video + Speech
          </span>
        }
      />

      <div className="modality-grid">
        <div className="modality-stack">
          <section className="panel vision-panel">
            <div className="panel-heading">
              <div>
                <span className="section-kicker">IMAGE VISION</span>
                <h2>图像理解</h2>
              </div>
              <StatusBadge
                label={analysis?.mode === "model-vision" ? "视觉模型" : "端侧像素分析"}
                tone={analysis?.mode === "model-vision" ? "ready" : "running"}
              />
            </div>
            <label className="vision-dropzone">
              <input type="file" accept="image/*" hidden onChange={(event) => void handleImageFile(event)} />
              <span className="dropzone-icon">
                <Icon name="image" size={26} />
              </span>
              <strong>{fileName || "点击选择真实图片"}</strong>
              <small>真实读取像素 · 支持图表、票据、界面截图等场景结构化提取</small>
            </label>
            <div className="vision-hint-row">
              {SAMPLES.map((sample) => (
                <button
                  key={sample.kind}
                  type="button"
                  onClick={() => void analyzeSample(sample)}
                  disabled={visionLoading}
                >
                  {sample.label}
                </button>
              ))}
            </div>
            <div className="edge-vision-bar">
              <button
                className="secondary-button"
                type="button"
                onClick={() => void runEdgeVision()}
                disabled={!previewUrl || edgeLoading}
              >
                <Icon name={edgeLoading ? "loader-circle" : "cpu"} size={15} />
                {edgeLoading ? "端侧模型加载中…" : "端侧模型识别（浏览器内推理）"}
              </button>
              <small>可选增强 · Transformers.js + WebGPU/WASM · 图片不上传，离线自动回退像素分析</small>
            </div>
            {edgeResult ? (
              <div className="edge-vision-result">
                <div className="edge-vision-head">
                  <span className="scene-tag">{edgeResult.label}</span>
                  <span className="confidence-tag">
                    {Math.round(edgeResult.score * 100)}% · {edgeResult.runtime} · {edgeResult.latencyMs}ms ·{" "}
                    {edgeResult.model.split("/")[1] || edgeResult.model}
                  </span>
                </div>
                <div className="vision-labels">
                  {edgeResult.labels.map((item) => (
                    <span key={item.label}>
                      {item.label} · {Math.round(item.score * 100)}%
                    </span>
                  ))}
                </div>
              </div>
            ) : null}
            {visionLoading ? (
              <div className="video-progress">
                <span className="spinner" /> 正在读取真实像素特征并分析…
              </div>
            ) : analysis ? (
              <div className="vision-result">
                {previewUrl ? <img className="vision-preview" src={previewUrl} alt="已分析的图片" /> : null}
                <div className="vision-result-head">
                  <span className="scene-tag">{analysis.scene}</span>
                  <span className="confidence-tag">
                    置信度 {Math.round(analysis.confidence * 100)}% ·{" "}
                    {analysis.mode === "model-vision" ? "视觉模型推理" : "真实像素分析"}
                  </span>
                </div>
                <div className="vision-labels">
                  {analysis.labels.map((label) => (
                    <span key={label}>{label}</span>
                  ))}
                </div>
                <ul className="vision-insights">
                  {analysis.insights.map((insight) => (
                    <li key={insight}>{insight}</li>
                  ))}
                </ul>
                <div className="vision-pipeline">
                  {analysis.pipeline.map((step, index) => (
                    <span key={step}>
                      {index + 1}. {step}
                    </span>
                  ))}
                </div>
                <small className="vision-note">{analysis.note}</small>
              </div>
            ) : (
              <div className="cap-empty compact">
                <Icon name="scan" size={24} />
                <p>上传真实图片，系统读取像素并输出结构化洞察。</p>
              </div>
            )}
          </section>

          <section className="panel video-panel">
            <div className="panel-heading">
              <div>
                <span className="section-kicker">VIDEO FRAMES</span>
                <h2>视频理解</h2>
              </div>
              <StatusBadge
                label={videoSummary ? "已分析" : "待输入"}
                tone={videoSummary ? "ready" : "warning"}
              />
            </div>
            <label className="vision-dropzone">
              <input type="file" accept="video/*" hidden onChange={(event) => void handleVideoFile(event)} />
              <span className="dropzone-icon">
                <Icon name="video" size={26} />
              </span>
              <strong>{videoName || "点击选择真实视频"}</strong>
              <small>按时间点抽取 3 帧 · 逐帧做像素特征分析 · 原视频不上传服务端</small>
            </label>
            {videoLoading ? (
              <div className="video-progress">
                <span className="spinner" /> 正在解码视频并抽取关键帧…
              </div>
            ) : videoSummary ? (
              <div className="video-result">
                <div className="video-strip">
                  {videoFrames.map((frame, index) => (
                    <figure key={frame.time}>
                      <img src={frame.dataUrl} alt={"关键帧 " + (index + 1)} />
                      <figcaption>
                        第 {index + 1} 帧 · {frame.time}s
                      </figcaption>
                    </figure>
                  ))}
                </div>
                <div className="video-summary">
                  <div className="video-summary-head">
                    <span className="scene-tag">{videoSummary.scene}</span>
                    <span className="confidence-tag">
                      {videoMeta
                        ? videoMeta.duration + "s · " + videoMeta.width + "×" + videoMeta.height
                        : "多帧汇总"}
                    </span>
                  </div>
                  <ul className="vision-insights">
                    {videoSummary.insights.map((insight) => (
                      <li key={insight}>{insight}</li>
                    ))}
                  </ul>
                  <div className="vision-pipeline">
                    {videoSummary.pipeline.map((step, index) => (
                      <span key={step}>
                        {index + 1}. {step}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="cap-empty compact">
                <Icon name="video" size={24} />
                <p>上传真实视频，系统按时间点抽帧并逐帧分析画面内容。</p>
              </div>
            )}
          </section>
        </div>

        <div className="modality-stack">
          <section className="panel speech-panel">
            <div className="panel-heading">
              <div>
                <span className="section-kicker">VOICE RECOGNITION</span>
                <h2>语音识别 ASR</h2>
              </div>
              <StatusBadge
                label={
                  audioResult?.mode === "model-asr" ? "真实模型" : audioLoading ? "处理中" : "OpenAI 兼容"
                }
                tone={audioResult?.mode === "model-asr" ? "ready" : "warning"}
              />
            </div>
            <label className="vision-dropzone">
              <input
                type="file"
                accept="audio/*,.mp3,.wav,.m4a,.webm"
                hidden
                onChange={(event) => void handleAudioFile(event)}
              />
              <span className="dropzone-icon">
                <Icon name="mic" size={26} />
              </span>
              <strong>{audioName || "点击选择真实音频"}</strong>
              <small>≤4MB · 配置密钥后调用 /audio/transcriptions，未配置时明确标注而不伪造转写</small>
            </label>
            {audioLoading ? (
              <div className="video-progress">
                <span className="spinner" /> 正在上传至语音识别适配器…
              </div>
            ) : audioResult ? (
              <div className="vision-result">
                <div className="vision-result-head">
                  <span className="scene-tag">
                    {audioResult.mode === "model-asr" ? "模型转写" : "待配置模型"}
                  </span>
                  <span className="confidence-tag">
                    {audioResult.model} · {Math.round(audioResult.sizeBytes / 1024)} KB
                  </span>
                </div>
                {audioResult.text ? (
                  <p className="audio-transcript">{audioResult.text}</p>
                ) : (
                  <p className="vision-note">{audioResult.note}</p>
                )}
                <div className="vision-pipeline">
                  {audioResult.pipeline.map((step, index) => (
                    <span key={step}>
                      {index + 1}. {step}
                    </span>
                  ))}
                </div>
              </div>
            ) : (
              <div className="cap-empty compact">
                <Icon name="audio-lines" size={24} />
                <p>上传音频文件，验证真实 ASR 适配器与转写安全审查。</p>
              </div>
            )}
          </section>

          <section className="panel speech-panel">
            <div className="panel-heading">
              <div>
                <span className="section-kicker">VOICE SYNTHESIS</span>
                <h2>语音合成</h2>
              </div>
              <StatusBadge label="Web Speech API" tone="ready" />
            </div>
            <div className="speech-visualizer">
              <Icon name="volume-2" size={30} />
            </div>
            <label className="config-field">
              <span>朗读文本</span>
              <textarea rows={4} value={speechText} onChange={(event) => setSpeechText(event.target.value)} />
            </label>
            <button className="primary-button" type="button" onClick={speak}>
              <Icon name="volume-2" size={16} /> 朗读文本
            </button>
            <p className="composer-footnote">语音输入已集成在「智能对话」输入框中，可使用麦克风实时转写。</p>
          </section>

          <section className="panel speech-panel">
            <div className="panel-heading">
              <div>
                <span className="section-kicker">MULTIMODAL PIPELINE</span>
                <h2>端侧隐私优先</h2>
              </div>
            </div>
            <div className="capability-list">
              <span>
                <i className="mint">
                  <Icon name="image" size={15} />
                </i>
                <span>
                  <strong>图像像素提取</strong>
                  <small>Canvas 统计亮度、主色、边缘与版式</small>
                </span>
              </span>
              <span>
                <i className="blue">
                  <Icon name="video" size={15} />
                </i>
                <span>
                  <strong>视频抽帧汇总</strong>
                  <small>只上传关键帧特征，不上传原视频</small>
                </span>
              </span>
              <span>
                <i className="violet">
                  <Icon name="brain" size={15} />
                </i>
                <span>
                  <strong>三路径透明标注</strong>
                  <small>model-vision / local-pixels / no-input</small>
                </span>
              </span>
            </div>
          </section>
        </div>
      </div>

      <section className="panel multimodal-fusion-panel">
        <div className="panel-heading">
          <div>
            <span className="section-kicker">CROSS-MODAL REASONING</span>
            <h2>多模态融合结论</h2>
          </div>
          <span className="trace-badge">
            图像 {analysis ? "1" : "0"} · 视频 {videoSummary ? "1" : "0"} · 语音{" "}
            {audioResult?.text ? "1" : "0"}
          </span>
        </div>
        <div className="fusion-grid">
          <div className="fusion-controls">
            <label className="config-field">
              <span>融合任务</span>
              <textarea
                rows={4}
                value={fusionQuestion}
                onChange={(event) => setFusionQuestion(event.target.value)}
              />
            </label>
            <button
              className="primary-button"
              type="button"
              onClick={() => void runFusion()}
              disabled={fusionLoading}
            >
              <Icon name={fusionLoading ? "loader-circle" : "brain-circuit"} size={16} />
              {fusionLoading ? "融合中…" : "生成跨模态结论"}
            </button>
            <p className="composer-footnote">
              有密钥时调用融合模型；无密钥时使用可解释本地融合，并明确标注结论边界。
            </p>
          </div>
          <div className="fusion-output">
            {fusionResult ? (
              <>
                <div className="fusion-head">
                  <span className="scene-tag">
                    {fusionResult.mode === "llm-fusion" ? "模型融合" : "本地融合"}
                  </span>
                  <span className="confidence-tag">
                    {fusionResult.model} · {fusionResult.modalities.join(" + ")}
                  </span>
                </div>
                <p className="fusion-conclusion">{fusionResult.conclusion}</p>
                <div className="fusion-columns">
                  <div>
                    <strong>融合洞察</strong>
                    <ul className="vision-insights">
                      {fusionResult.insights.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <strong>风险与不确定性</strong>
                    <ul className="vision-insights">
                      {fusionResult.risks.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
                <div className="vision-pipeline">
                  {fusionResult.pipeline.map((step, index) => (
                    <span key={step}>
                      {index + 1}. {step}
                    </span>
                  ))}
                </div>
                <small className="vision-note">{fusionResult.safety.summary}</small>
              </>
            ) : (
              <div className="cap-empty compact">
                <Icon name="brain-circuit" size={24} />
                <p>完成至少一种模态后，生成跨模态结论、风险与下一步建议。</p>
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
