import { describe, expect, it } from "vitest";
import {
  googleWriteReviewUrl,
  shouldShowGoogleReviewPrompt,
} from "@/lib/google-review-prompt";

describe("Google review prompt", () => {
  it("shows only at or above the threshold when a Place ID is set", () => {
    expect(
      shouldShowGoogleReviewPrompt({ rating: 4, threshold: 4, placeId: "ChIJabc" }),
    ).toBe(true);
    expect(
      shouldShowGoogleReviewPrompt({ rating: 5, threshold: 4, placeId: "ChIJabc" }),
    ).toBe(true);
    expect(
      shouldShowGoogleReviewPrompt({ rating: 3, threshold: 4, placeId: "ChIJabc" }),
    ).toBe(false);
    expect(
      shouldShowGoogleReviewPrompt({ rating: 5, threshold: 4, placeId: "" }),
    ).toBe(false);
  });

  it("uses the default threshold of 4 and an override review link", () => {
    expect(shouldShowGoogleReviewPrompt({ rating: 4, placeId: "ChIJabc" })).toBe(true);
    expect(
      shouldShowGoogleReviewPrompt({
        rating: 4,
        placeId: "",
        reviewLink: "https://g.page/r/example/review",
      }),
    ).toBe(true);
    expect(googleWriteReviewUrl("ChIJabc")).toBe(
      "https://search.google.com/local/writereview?placeid=ChIJabc",
    );
  });
});
