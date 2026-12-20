import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown";

describe("Markdown", () => {
  it("renders headings, lists and inline formatting as React nodes", () => {
    render(<Markdown content={"## 标题\n\n- **重点** 内容\n- 使用 \u0060code\u0060"} />);
    expect(screen.getByRole("heading", { name: "标题", level: 3 })).toBeInTheDocument();
    expect(screen.getByText("重点").tagName).toBe("STRONG");
    expect(screen.getByText("code").tagName).toBe("CODE");
  });

  it("does not execute raw HTML from model output", () => {
    const { container } = render(<Markdown content={"<img src=x onerror=alert(1)>"} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("<img");
  });
});
