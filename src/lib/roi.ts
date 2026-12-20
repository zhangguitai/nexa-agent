import type { ValueInputs } from "../types";

export interface RoiResult {
  annualSavings: number;
  annualCost: number;
  net: number;
  roiPercent: number;
  breakEvenHours: number;
  rate: number;
  positive: boolean;
}

export function calculateRoi(input: ValueInputs): RoiResult {
  const seats = Math.max(1, Number(input.seats) || 1);
  const hourlyCost = Math.max(1, Number(input.hourlyCost) || 1);
  const hoursSaved = Math.max(0, Number(input.hoursSaved) || 0);
  const rate = input.plan === "pro" ? 128 : 68;
  const annualSavings = seats * hoursSaved * 52 * hourlyCost;
  const annualCost = seats * rate * 12;
  const net = annualSavings - annualCost;
  const roiPercent = annualCost ? Math.round((annualSavings / annualCost - 1) * 100) : 0;
  const breakEvenHours = annualCost / (seats * 52 * hourlyCost);
  return {
    annualSavings,
    annualCost,
    net,
    roiPercent,
    breakEvenHours,
    rate,
    positive: net >= 0,
  };
}
