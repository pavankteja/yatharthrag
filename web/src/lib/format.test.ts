import { describe, expect, it } from "vitest";
import { formatMetric, percentile, ratioFromRate } from "./format";

describe("formatMetric", () => {
  it("shows a metric with its denominator and percentage", () => {
    expect(formatMetric({ num: 31, den: 32 })).toBe("31/32 (96.9%)");
    expect(formatMetric({ num: 10, den: 10 })).toBe("10/10 (100.0%)");
  });

  it("recovers the count from a rate and its denominator", () => {
    expect(ratioFromRate(0.9714, 35)).toEqual({ num: 34, den: 35 });
    expect(formatMetric(ratioFromRate(0.9688, 32))).toBe("31/32 (96.9%)");
  });

  it("never invents a value without a denominator", () => {
    expect(ratioFromRate(0.5, 0)).toBeNull();
    expect(ratioFromRate(undefined, 10)).toBeNull();
    expect(formatMetric(null)).toBe("n/a");
  });

  it("computes nearest-rank percentiles", () => {
    expect(percentile([5, 1, 3, 2, 4], 50)).toBe(3);
    expect(percentile([], 95)).toBeNull();
  });
});
