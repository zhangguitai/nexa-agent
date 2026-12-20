import { beforeEach, describe, expect, it } from "vitest";
import { useAppStore } from "./useAppStore";

describe("app store", () => {
  beforeEach(() => {
    localStorage.clear();
    useAppStore.setState({
      conversations: [{ id: "c1", title: "测试", agent: "NEXA", time: "10:00", messages: [] }],
      activeConversationId: "c1",
      generating: false,
      tasks: [],
    });
  });

  it("creates a conversation and adds messages", () => {
    const id = useAppStore.getState().createConversation("新任务");
    expect(useAppStore.getState().activeConversationId).toBe(id);
    useAppStore.getState().addMessage(id, { id: "m1", role: "user", content: "你好", time: "10:01" });
    expect(useAppStore.getState().conversations.find((item) => item.id === id)?.messages).toHaveLength(1);
  });

  it("patches a streaming message in place", () => {
    useAppStore
      .getState()
      .addMessage("c1", { id: "m1", role: "assistant", content: "", time: "10:01", streaming: true });
    useAppStore.getState().patchMessage("c1", "m1", { content: "完成", streaming: false });
    const message = useAppStore.getState().conversations[0].messages[0];
    expect(message.content).toBe("完成");
    expect(message.streaming).toBe(false);
  });
});
