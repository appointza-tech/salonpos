import { ActionReq } from "@/model/actionreq";
import { ActionRes } from "@/model/actionres";
import { AxiosHelperUtils } from "@/utils/axioshelper.util";
import { environment } from "@/utils/environment.util";
import type { Row } from "@/store";
import { toRow } from "@/entity-row";
import type { CustomerPosLookupRes } from "@/model/customers";

export type PublicSalonBootstrap = {
  orgId: number;
  name: string;
  slug: string;
  brandColor: string;
  logo: string;
  bookingRules: string;
  referralRules: string;
  billSettings: string;
  publicBookingShowPrizeWheel: string;
  publicBookingShowScratchCard: string;
  walkInRewardMode?: string;
  rewardWheelWeights?: string;
  rewardScratchWeights?: string;
  rewardCustomerTierWeights?: string;
  serviceDisplaySettings?: string;
  googleReviewMinRating?: number;
  location: Record<string, unknown> | null;
  locations: Record<string, unknown>[];
  services: Record<string, unknown>[];
  staff: Record<string, unknown>[];
  shifts: Record<string, unknown>[];
  leaves: Record<string, unknown>[];
  loyaltyPrograms: Record<string, unknown>[];
  qrOffers: Record<string, unknown>[];
  membershipPlans: Record<string, unknown>[];
  appointments: Record<string, unknown>[];
  wheelSegments: Record<string, unknown>[];
  scratchPrizes: Record<string, unknown>[];
};

function rowList(items: Record<string, unknown>[] | undefined): Row[] {
  return (items ?? []).map((item) => toRow(item));
}

/** Public bootstrap rows omit orgId; catalogue filters require it on every collection. */
export function stampBootstrapOrgRows(rows: Row[], orgKey: string): Row[] {
  return rows.map((row) => ({
    ...row,
    orgId: row.orgId ?? orgKey,
  }));
}

/** Maps public bootstrap payload into DataProvider collection keys. */
export function bootstrapToDb(bootstrap: PublicSalonBootstrap): Record<string, Row[]> {
  const orgId = bootstrap.orgId;
  const orgRow = toRow({
    orgId,
    name: bootstrap.name,
    slug: bootstrap.slug,
    brandColor: bootstrap.brandColor,
    logo: bootstrap.logo,
    bookingRules: bootstrap.bookingRules,
    referralRules: bootstrap.referralRules,
    billSettings: bootstrap.billSettings,
    publicBookingShowPrizeWheel: bootstrap.publicBookingShowPrizeWheel,
    publicBookingShowScratchCard: bootstrap.publicBookingShowScratchCard,
    walkInRewardMode: bootstrap.walkInRewardMode ?? "",
    rewardWheelWeights: bootstrap.rewardWheelWeights ?? "",
    rewardScratchWeights: bootstrap.rewardScratchWeights ?? "",
    rewardCustomerTierWeights: bootstrap.rewardCustomerTierWeights ?? "",
    serviceDisplaySettings: bootstrap.serviceDisplaySettings ?? "",
    googleReviewMinRating: bootstrap.googleReviewMinRating ?? 4,
  });
  const orgKey = String(orgId);
  return {
    organizations: [orgRow],
    locations: rowList(bootstrap.locations).map((row) => ({
      ...row,
      orgId: row.orgId ?? orgKey,
      status: row.status ?? "Active",
    })),
    services: stampBootstrapOrgRows(rowList(bootstrap.services), orgKey),
    staff: stampBootstrapOrgRows(rowList(bootstrap.staff), orgKey),
    shifts: stampBootstrapOrgRows(rowList(bootstrap.shifts), orgKey),
    leaves: stampBootstrapOrgRows(rowList(bootstrap.leaves), orgKey),
    loyalty: stampBootstrapOrgRows(rowList(bootstrap.loyaltyPrograms), orgKey),
    qrOffers: stampBootstrapOrgRows(rowList(bootstrap.qrOffers), orgKey),
    membershipPlans: stampBootstrapOrgRows(rowList(bootstrap.membershipPlans), orgKey),
    appointments: stampBootstrapOrgRows(rowList(bootstrap.appointments), orgKey),
    wheelSegments: stampBootstrapOrgRows(rowList(bootstrap.wheelSegments), orgKey),
    scratchPrizes: stampBootstrapOrgRows(rowList(bootstrap.scratchPrizes), orgKey),
    customers: [],
    qrCheckins: [],
    loyaltyTransactions: [],
  };
}

export type PublicWalkInCheckInRes = {
  firstName: string;
  checkInId: number;
  tier: string;
  scratchEligible: boolean;
  wheelEligible: boolean;
  customerId: number;
  message: string;
};

export type PublicBookAppointmentRes = {
  appointment: Record<string, unknown>;
  customer: Record<string, unknown>;
};

class PublicSalonService {
  private readonly http = new AxiosHelperUtils();

  private path(slug: string, action: string) {
    return `${environment.baseurl}/api/public/${encodeURIComponent(slug)}/${action}`;
  }

  async bootstrap(slug: string, locationId = 0, signal?: AbortSignal): Promise<PublicSalonBootstrap> {
    const q = locationId > 0 ? `?locationId=${locationId}` : "";
    const resp = await this.http.get<ActionRes<PublicSalonBootstrap>>(
      `${this.path(slug, "bootstrap")}${q}`,
      true,
      {},
      signal,
    );
    return resp.item;
  }

  async lookupCustomer(
    slug: string,
    req: { locationId: number; phone: string },
  ): Promise<CustomerPosLookupRes> {
    return this.post<typeof req, CustomerPosLookupRes>(slug, "lookup-customer", req);
  }

  async ensureGuest(
    slug: string,
    req: { locationId: number; name: string; phone: string },
  ): Promise<{ customer: Record<string, unknown> }> {
    return this.post(slug, "ensure-guest", req);
  }

  async walkInCheckIn(
    slug: string,
    req: { locationId: number; name: string; phone: string; birthday?: string },
  ): Promise<PublicWalkInCheckInRes> {
    return this.post(slug, "walk-in-check-in", req);
  }

  async bookAppointment(slug: string, req: Record<string, unknown>): Promise<PublicBookAppointmentRes> {
    return this.post(slug, "book-appointment", req);
  }

  async validateWalkInCode(
    slug: string,
    req: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    return this.post(slug, "validate-walk-in-code", req);
  }

  async recordWheelSpin(
    slug: string,
    req: {
      locationId: number;
      customerId: number;
      segmentId: number;
      checkinId?: number;
      programId?: number;
    },
  ): Promise<{ ok: boolean; duplicate?: boolean; label: string; recordId: number; error?: string }> {
    return this.post(slug, "record-wheel-spin", req);
  }

  async recordScratchPlay(
    slug: string,
    req: {
      locationId: number;
      customerId: number;
      prizeId: number;
      checkinId?: number;
      programId?: number;
    },
  ): Promise<{ ok: boolean; duplicate?: boolean; label: string; recordId: number; error?: string }> {
    return this.post(slug, "record-scratch-play", req);
  }

  async submitFeedback(
    slug: string,
    req: {
      locationId: number;
      customerId?: number;
      customer: string;
      staff: string;
      outlet: string;
      rating: number;
      nps: number;
      channel: string;
      comment: string;
      googleReviewPrompted?: number;
      googleReviewClicked?: number;
    },
  ): Promise<{ feedback: Record<string, unknown>; message: string }> {
    return this.post(slug, "submit-feedback", req);
  }

  async markGoogleReviewClick(
    slug: string,
    req: { feedbackId: number; locationId?: number },
  ): Promise<boolean> {
    return this.post(slug, "google-review-click", req);
  }

  private async post<TReq, TRes>(slug: string, action: string, req: TReq): Promise<TRes> {
    const resp = await this.http.post<ActionRes<TRes>>(
      this.path(slug, action),
      { item: req } satisfies ActionReq<TReq>,
      true,
    );
    return resp.item;
  }
}

export const publicSalonService = new PublicSalonService();