import { describe, expect, it } from "vitest";
import { calculateRoi } from "./roi";

describe("ROI calculator", () => {
  it("computes annual savings, cost and ROI", () => {
    const result = calculateRoi({ seats: 20, hoursSaved: 4, hourlyCost: 80, plan: "standard" });
    expect(result.annualSavings).toBe(20 * 4 * 52 * 80);
    expect(result.annualCost).toBe(20 * 68 * 12);
    expect(result.net).toBe(result.annualSavings - result.annualCost);
    expect(result.positive).toBe(true);
  });

  it("uses pro pricing when selected", () => {
    const result = calculateRoi({ seats: 10, hoursSaved: 2, hourlyCost: 60, plan: "pro" });
    expect(result.rate).toBe(128);
    expect(result.annualCost).toBe(10 * 128 * 12);
  });
});
