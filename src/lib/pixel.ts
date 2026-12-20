import type { VisionFeatures } from "../types";

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("图片读取失败"));
    reader.readAsDataURL(file);
  });
}

export function extractPixelFeatures(dataUrl: string): Promise<VisionFeatures> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 320 / Math.max(image.width, image.height));
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) throw new Error("Canvas 不可用");
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const colors = new Set<number>();
        let brightness = 0;
        let white = 0;
        let satSum = 0;
        let edges = 0;
        let horizontal = 0;
        let count = 0;
        const w = canvas.width;
        const h = canvas.height;
        const lum = (i: number) => 0.299 * pixels[i] + 0.587 * pixels[i + 1] + 0.114 * pixels[i + 2];
        for (let y = 0; y < h; y += 1) {
          for (let x = 0; x < w; x += 1) {
            const i = (y * w + x) * 4;
            const r = pixels[i];
            const g = pixels[i + 1];
            const b = pixels[i + 2];
            const l = lum(i);
            brightness += l;
            count += 1;
            if (l > 232) white += 1;
            const mx = Math.max(r, g, b);
            const mn = Math.min(r, g, b);
            satSum += mx === 0 ? 0 : ((mx - mn) / mx) * 100;
            colors.add(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4));
            if (x > 0) {
              const prev = lum(i - 4);
              if (Math.abs(l - prev) > 28) {
                edges += 1;
                if (y > 0 && Math.abs(lum(i - w * 4) - lum(i - w * 4 - 4)) <= 28) horizontal += 1;
              }
            }
          }
        }
        resolve({
          width: image.width,
          height: image.height,
          brightness: brightness / Math.max(1, count),
          colorCount: colors.size,
          whiteRatio: white / Math.max(1, count),
          saturation: satSum / Math.max(1, count),
          edgeDensity: edges / Math.max(1, count),
          horizontalRatio: edges ? horizontal / edges : 0,
        });
      } catch (error) {
        reject(error instanceof Error ? error : new Error("像素分析失败"));
      }
    };
    image.onerror = () => reject(new Error("图片解码失败"));
    image.src = dataUrl;
  });
}

export type SampleKind = "chart" | "receipt" | "ui";

export function makeSampleImage(kind: SampleKind): { dataUrl: string; size: number } {
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 560;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { dataUrl: "", size: 0 };
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  if (kind === "chart") {
    ctx.fillStyle = "#eef4f0";
    ctx.fillRect(60, 60, 780, 440);
    ctx.fillStyle = "#0d9075";
    const bars = [120, 190, 260, 160, 310, 240];
    bars.forEach((height, index) => {
      ctx.fillRect(110 + index * 120, 450 - height, 66, height);
    });
    ctx.strokeStyle = "#34413e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(80, 460);
    ctx.lineTo(820, 460);
    ctx.stroke();
    ctx.fillStyle = "#17211f";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText("Monthly Operations Metrics", 90, 105);
  } else if (kind === "receipt") {
    ctx.fillStyle = "#f7f8f5";
    ctx.fillRect(170, 44, 560, 480);
    ctx.fillStyle = "#17211f";
    ctx.font = "bold 30px sans-serif";
    ctx.fillText("INVOICE / RECEIPT", 230, 105);
    ctx.strokeStyle = "#c7d0c9";
    ctx.lineWidth = 3;
    for (let y = 150; y <= 430; y += 38) {
      ctx.beginPath();
      ctx.moveTo(220, y);
      ctx.lineTo(680, y);
      ctx.stroke();
    }
    ctx.fillStyle = "#df7546";
    ctx.fillRect(580, 455, 90, 28);
  } else {
    ctx.fillStyle = "#f2f4ef";
    ctx.fillRect(0, 0, 900, 560);
    ctx.fillStyle = "#101916";
    ctx.fillRect(0, 0, 180, 560);
    const cards = [
      [220, 80, 300, 120],
      [560, 80, 280, 120],
      [220, 240, 300, 240],
      [560, 240, 280, 240],
    ];
    cards.forEach(([x, y, w, h], index) => {
      ctx.fillStyle = ["#e3f5ee", "#e9f0fa", "#efedfa", "#fbf1de"][index];
      ctx.fillRect(x, y, w, h);
    });
    ctx.fillStyle = "#0d9075";
    ctx.fillRect(230, 100, 120, 24);
    ctx.fillStyle = "#3f78c5";
    ctx.fillRect(570, 100, 100, 24);
    ctx.fillStyle = "#7163c7";
    ctx.fillRect(240, 280, 170, 18);
    ctx.fillStyle = "#b57a21";
    ctx.fillRect(580, 280, 130, 18);
  }

  const dataUrl = canvas.toDataURL("image/png");
  return { dataUrl, size: Math.round((dataUrl.length * 3) / 4) };
}

export interface VideoFrame {
  time: number;
  dataUrl: string;
}

export interface VideoExtraction {
  frames: VideoFrame[];
  duration: number;
  width: number;
  height: number;
}

export function extractVideoFrames(file: File, count = 3): Promise<VideoExtraction> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    const url = URL.createObjectURL(file);
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    let settled = false;
    const cleanup = () => {
      URL.revokeObjectURL(url);
    };
    const fail = (message: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(message));
    };

    video.onerror = () => fail("视频解码失败");
    video.onloadedmetadata = async () => {
      try {
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        if (!duration) throw new Error("无法读取视频时长");
        const canvas = document.createElement("canvas");
        const scale = Math.min(1, 640 / Math.max(video.videoWidth, video.videoHeight));
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas 不可用");
        const frames: VideoFrame[] = [];
        const total = Math.max(1, count);
        for (let i = 0; i < total; i += 1) {
          const ratio = (i + 1) / (total + 1);
          const time = Math.max(0.05, Math.min(duration - 0.05, duration * ratio));
          await new Promise<void>((seekResolve, seekReject) => {
            const timer = window.setTimeout(() => seekReject(new Error("视频抽帧超时")), 5000);
            video.onseeked = () => {
              window.clearTimeout(timer);
              seekResolve();
            };
            video.currentTime = time;
          });
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          frames.push({ time: Number(time.toFixed(2)), dataUrl: canvas.toDataURL("image/jpeg", 0.82) });
        }
        settled = true;
        cleanup();
        resolve({ frames, duration, width: video.videoWidth, height: video.videoHeight });
      } catch (error) {
        fail(error instanceof Error ? error.message : "视频抽帧失败");
      }
    };
    video.src = url;
  });
}
