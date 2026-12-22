import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MetricCard } from "./MetricCard";

describe("MetricCard", () => {
  it("renders label, value and hint", () => {
    render(
      <MetricCard label="知识分块" value={47} hint="BM25 + TF-IDF + 本地向量" icon="layers" tone="blue" />,
    );
    expect(screen.getByText("知识分块")).toBeInTheDocument();
    expect(screen.getByText("47")).toBeInTheDocument();
    expect(screen.getByText("BM25 + TF-IDF + 本地向量")).toBeInTheDocument();
  });
});
