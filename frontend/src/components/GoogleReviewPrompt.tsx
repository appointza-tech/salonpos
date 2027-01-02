import { Button } from "@/components/ui/button";
import { googleWriteReviewUrl } from "@/lib/google-review-prompt";

export function GoogleReviewPrompt({
  placeId,
  reviewLink,
  onReviewClick,
  onDone,
}: {
  placeId: string;
  reviewLink?: string;
  onReviewClick?: () => void;
  onDone?: () => void;
}) {
  const href = googleWriteReviewUrl(placeId, reviewLink);
  if (!href) return null;
  return (
    <div className="rounded-xl border border-border bg-card p-5 shadow-sm" data-testid="google-review-prompt">
      <h2 className="font-display text-lg">Thank you for your feedback</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        If you have a moment, a Google review helps other guests find the salon.
      </p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button asChild>
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            onClick={() => onReviewClick?.()}
          >
            Review us on Google
          </a>
        </Button>
        {onDone ? (
          <Button type="button" variant="outline" onClick={onDone}>
            Done
          </Button>
        ) : null}
      </div>
    </div>
  );
}
