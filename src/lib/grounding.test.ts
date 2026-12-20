import { describe, expect, it } from "vitest";
import { computeGrounding } from "./grounding";

describe("grounding", () => {
  it("returns strong verdict for cited answer supported by evidence", () => {
    const sources = [
      { id: "a", title: "数据保留规范", type: "制度规范" },
      { id: "b", title: "审计日志规范", type: "制度规范" }
    ];
    const evidence = ["生产对话记录默认保留 90 天，审计日志保留 180 天，超过期限自动归档删除。"];
    const report = computeGrounding("对话记录保留 90 天[1]，审计日志保留 180 天[2]。", sources, evidence);
    expect(report.verdict).toBe("strong");
    expect(report.validCitationCount).toBe(2);
    expect(report.lexicalSupport).toBeGreaterThan(0.4);
  });

  it("flags answers without valid citations as partial or weak", () => {
    const sources = [{ id: "a", title: "定价政策", type: "商业资料" }];
    const report = computeGrounding("企业版支持私有化部署。", sources, ["企业版支持私有化部署与数据不出域方案。"]);
    expect(report.citationCoverage).toBe(0);
    expect(report.verdict).not.toBe("strong");
  });

  it("handles answers with no sources", () => {
    const report = computeGrounding("你好，我是 NEXA。", []);
    expect(report.verdict).toBe("strong");
    expect(report.lexicalSupport).toBe(1);
  });
});
