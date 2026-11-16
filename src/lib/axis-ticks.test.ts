import { describe, expect, it } from "vitest";
import { zeroBasedTicks } from "./axis-ticks";

describe("zeroBasedTicks", () => {
  it("includes zero and uses round steps for negative values", () => {
    expect(zeroBasedTicks([-25_050, -25_050])).toEqual([-30_000, -20_000, -10_000, 0]);
  });

  it("covers positive and mixed ranges evenly", () => {
    expect(zeroBasedTicks([100_000, 80_000])).toEqual([0, 25_000, 50_000, 75_000, 100_000]);
    expect(zeroBasedTicks([-50_000, 150_000])).toEqual([-50_000, 0, 50_000, 100_000, 150_000]);
  });

  it("still draws an axis when everything is zero", () => {
    expect(zeroBasedTicks([0, 0])).toEqual([0]);
  });
});
