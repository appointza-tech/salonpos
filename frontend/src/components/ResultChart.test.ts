import { describe, expect, it } from "vitest";
import { CHART_KIND_OPTIONS, RESULT_CHART_COLORS, chartColor } from "@/components/ResultChart";

describe("result chart colours", () => {
  it("gives neighbouring bars different colours", () => {
    expect(chartColor(0)).not.toBe(chartColor(1));
    expect(chartColor(1)).not.toBe(chartColor(2));
  });

  it("cycles the palette", () => {
    expect(chartColor(RESULT_CHART_COLORS.length)).toBe(chartColor(0));
  });

  it("offers bar, pie and other chart types", () => {
    expect(CHART_KIND_OPTIONS.map((option) => option.value)).toEqual(["bar", "pie", "donut", "line", "area"]);
  });
});
