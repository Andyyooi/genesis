import { describe, expect, it } from "vitest";
import { fairRangeSortValue, type ListFairRange } from "@/lib/fair-range-summary";

function range(position: "below" | "inside" | "above", low: number, high: number, price: number): ListFairRange {
  return { available: true, position, positionText: null, low, high, price };
}

describe("cheapest vs fair range sort", () => {
  it("puts below-range first, then inside, then above, whatever the range width", () => {
    const values = [
      fairRangeSortValue(range("above", 1, 1.1, 1.2)),
      fairRangeSortValue(range("inside", 1, 2, 1.9)),
      fairRangeSortValue(range("inside", 1, 2, 1.1)),
      fairRangeSortValue(range("below", 1, 1.2, 0.95)),
      fairRangeSortValue(range("below", 1, 1.2, 0.7)),
    ] as number[];
    expect([...values].sort((a, b) => b - a)).toEqual([values[4], values[3], values[2], values[1], values[0]]);
  });

  it("leaves stocks without a fair range or price unsorted", () => {
    expect(fairRangeSortValue(undefined)).toBeNull();
    expect(fairRangeSortValue({ available: true, position: "below", low: 1, high: 1.2, price: null })).toBeNull();
  });
});
