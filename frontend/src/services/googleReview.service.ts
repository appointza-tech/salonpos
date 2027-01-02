/** Auto-generated — run: node scripts/generate-api-services.mjs */
import { KriosBaseService } from "@/services/krios-base.service";
import type { GoogleReviewRes } from "@/model/googleReviews";

export type GooglePlaceReviewDto = {
  author: string;
  authorUri: string;
  photoUri: string;
  rating: number;
  text: string;
  relativeTime: string;
};

export type GooglePlaceDetailsRes = {
  configured: boolean;
  setupMessage: string;
  placeId: string;
  rating: number;
  reviewCount: number;
  mapsUrl: string;
  reviewUrl: string;
  reviews: GooglePlaceReviewDto[];
  syncedAt: string;
  cached: boolean;
};

export class GoogleReviewService extends KriosBaseService<GoogleReviewRes> {
  constructor() {
    super("GoogleReview");
  }

  async placeDetails(req: { orgId: number; locationId: number; refresh?: boolean }): Promise<GooglePlaceDetailsRes> {
    return this.postAction<typeof req, GooglePlaceDetailsRes>("PlaceDetails", req);
  }

  async markReviewClicked(req: { orgId: number; feedbackId: number; locationId?: number }): Promise<boolean> {
    return this.postAction<typeof req, boolean>("MarkReviewClicked", req);
  }
}

export const googleReviewService = new GoogleReviewService();
