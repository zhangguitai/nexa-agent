import { describe, expect, it } from "vitest";
import { shortSeal } from "./download";

describe("shortSeal", () => {
  it("abbreviates long SHA-256 seals while keeping head and tail", () => {
    const seal = "a".repeat(64);
    expect(shortSeal(seal)).toBe(`${"a".repeat(8)}…${"a".repeat(6)}`);
    expect(shortSeal(seal)).toHaveLength(15);
  });

  it("falls back to a readable label when seal is missing", () => {
    expect(shortSeal(undefined)).toBe("未封存");
    expect(shortSeal("")).toBe("未封存");
    expect(shortSeal("short-seal")).toBe("short-seal");
  });
});
