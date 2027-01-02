import { describe, expect, it } from "vitest";
import { formatApplySummary, namesMatch } from "@/lib/outlet-apply";

describe("outlet apply helpers", () => {
  it("treats names as duplicates after trim and case fold", () => {
    expect(namesMatch(" Haircut ", "haircut")).toBe(true);
    expect(namesMatch("Haircut", "Color")).toBe(false);
  });

  it("formats created and skipped counts per outlet", () => {
    const text = formatApplySummary(
      {
        created: 2,
        skipped: 1,
        outlets: [
          { locationId: 2, name: "Annex", created: 1, skipped: 1 },
          { locationId: 3, name: "Mall", created: 1, skipped: 0 },
        ],
      },
      "services",
    );
    expect(text).toContain("2 created, 1 skipped");
    expect(text).toContain("Annex: 1 created, 1 skipped");
    expect(text).toContain("Mall: 1 created, 0 skipped");
  });
});
