import { describe, expect, it } from "vitest";
import { parseSSEFrame } from "./sse";

describe("SSE parser", () => {
  it("parses event name and JSON payload", () => {
    expect(parseSSEFrame('event: delta\ndata: {"text":"你好"}')).toEqual({
      event: "delta",
      data: { text: "你好" }
    });
  });

  it("ignores DONE and keep-alive frames", () => {
    expect(parseSSEFrame("data: [DONE]")).toBeNull();
    expect(parseSSEFrame(": keep-alive")).toBeNull();
  });

  it("supports CRLF and multiple data lines", () => {
    expect(parseSSEFrame("event: note\r\ndata: 第一行\r\ndata: 第二行")).toEqual({
      event: "note",
      data: "第一行\n第二行"
    });
  });
});
