import type { SSEFrame } from "../types";

export interface StreamSSEOptions<T = unknown> {
  method?: string;
  headers?: Record<string, string>;
  body?: unknown;
  signal?: AbortSignal;
  onEvent: (event: string, data: T) => void;
  fetchImpl?: typeof fetch;
}

export function parseSSEFrame<T = unknown>(frame: string): SSEFrame<T> | null {
  let event = "message";
  const dataLines: string[] = [];
  for (const line of String(frame || "").split(/\r?\n/)) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim() || "message";
    } else if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trimStart());
    }
  }
  if (!dataLines.length) return null;
  const raw = dataLines.join("\n");
  if (!raw || raw === "[DONE]") return null;
  let data: unknown = raw;
  try {
    data = JSON.parse(raw);
  } catch {
    // Non-JSON SSE payloads are returned as raw strings.
  }
  return { event, data: data as T };
}

export async function streamSSE<T = unknown>(
  url: string,
  options: StreamSSEOptions<T>,
): Promise<{ completed: boolean; frames: number }> {
  const fetcher = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    Accept: "text/event-stream",
    ...(options.body !== undefined ? { "Content-Type": "application/json" } : {}),
    ...(options.headers ?? {}),
  };
  const response = await fetcher(url, {
    method: options.method ?? "POST",
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  });

  if (!response.ok || !response.body) {
    let detail = "";
    try {
      detail = (await response.text()).slice(0, 240);
    } catch {
      // Ignore unreadable error bodies.
    }
    throw new Error(detail || "SSE 接口返回 " + response.status);
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let frames = 0;

  const consumeFrame = (frame: string) => {
    const parsed = parseSSEFrame<T>(frame);
    if (!parsed) return;
    frames += 1;
    options.onEvent(parsed.event, parsed.data);
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");
      let index = buffer.indexOf("\n\n");
      while (index !== -1) {
        consumeFrame(buffer.slice(0, index));
        buffer = buffer.slice(index + 2);
        index = buffer.indexOf("\n\n");
      }
    }
    buffer += decoder.decode();
    if (buffer.trim()) consumeFrame(buffer.replace(/\r\n/g, "\n"));
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Stream already closed.
    }
  }

  return { completed: true, frames };
}
