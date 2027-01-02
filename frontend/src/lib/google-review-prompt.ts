export const DEFAULT_GOOGLE_REVIEW_MIN_RATING = 4;

export function googleReviewMinRating(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_GOOGLE_REVIEW_MIN_RATING;
  return Math.min(5, Math.round(n));
}

export function googlePlaceIdOf(row: Record<string, unknown> | null | undefined) {
  if (!row) return "";
  return String(row["googlePlaceId"] ?? row["placeId"] ?? "").trim();
}

export function googleReviewLinkOf(row: Record<string, unknown> | null | undefined) {
  if (!row) return "";
  return String(row["googleReviewLink"] ?? "").trim();
}

export function googleWriteReviewUrl(placeId: string, overrideLink?: string) {
  const custom = String(overrideLink ?? "").trim();
  if (custom) return custom;
  const id = String(placeId ?? "").trim();
  if (!id) return "";
  return `https://search.google.com/local/writereview?placeid=${encodeURIComponent(id)}`;
}

export function shouldShowGoogleReviewPrompt(input: {
  rating: number;
  threshold?: unknown;
  placeId?: string;
  reviewLink?: string;
}) {
  const rating = Number(input.rating) || 0;
  const threshold = googleReviewMinRating(input.threshold);
  if (rating < threshold) return false;
  return Boolean(googleWriteReviewUrl(input.placeId ?? "", input.reviewLink));
}
