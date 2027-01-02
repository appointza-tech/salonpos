namespace Krios.Models.Krios
{
  public class PublicLocationDto
  {
    public long id { get; set; }
    public long orgId { get; set; }
    public long locationId { get; set; }
    public string status { get; set; } = "Active";
    public string name { get; set; } = "";
    public string address { get; set; } = "";
    public string phone { get; set; } = "";
    public string city { get; set; } = "";
    public decimal? lat { get; set; }
    public decimal? lng { get; set; }
    public string googleMapsUrl { get; set; } = "";
    public string placeId { get; set; } = "";
    public string googlePlaceId { get; set; } = "";
    public string googleReviewLink { get; set; } = "";
  }

  public class PublicServiceDto
  {
    public long id { get; set; }
    public long locationId { get; set; }
    public string name { get; set; } = "";
    public decimal price { get; set; }
    public long duration { get; set; }
    public string category { get; set; } = "";
    public string active { get; set; } = "";
    public bool isActive { get; set; }
  }

  public class PublicStaffDto
  {
    public long id { get; set; }
    public long locationId { get; set; }
    public string name { get; set; } = "";
    public string role { get; set; } = "";
    public string outlet { get; set; } = "";
    public string serviceIds { get; set; } = "";
    public string workingHours { get; set; } = "";
    public string status { get; set; } = "";
  }

  /** Busy slot for public booking — no customer or appointment id. */
  public class PublicBusySlotDto
  {
    public long locationId { get; set; }
    public long staffId { get; set; }
    public string date { get; set; } = "";
    public string time { get; set; } = "";
    public long duration { get; set; }
    public string status { get; set; } = "";
  }

  public class PublicShiftDto
  {
    public long locationId { get; set; }
    public long staffId { get; set; }
    public string date { get; set; } = "";
    public string startTime { get; set; } = "";
    public string endTime { get; set; } = "";
    public string splitStart { get; set; } = "";
    public string splitEnd { get; set; } = "";
    public string weeklyOff { get; set; } = "";
    public string status { get; set; } = "";
  }

  public class PublicLeaveDto
  {
    public long locationId { get; set; }
    public long staffId { get; set; }
    public string fromDate { get; set; } = "";
    public string toDate { get; set; } = "";
    public string status { get; set; } = "";
  }

  public class PublicLoyaltyProgramDto
  {
    public long id { get; set; }
    public long locationId { get; set; }
    public string name { get; set; } = "";
    public string type { get; set; } = "";
    public decimal earnUnitRupees { get; set; }
    public decimal pointsPerUnit { get; set; }
    public decimal rupeesPerPoint { get; set; }
    public decimal minSpend { get; set; }
    public string tier { get; set; } = "";
    public string status { get; set; } = "";
  }

  public class PublicQrOfferDto
  {
    public long id { get; set; }
    public long locationId { get; set; }
    public string title { get; set; } = "";
    public string description { get; set; } = "";
    public string offerType { get; set; } = "";
    public string eligibleSegment { get; set; } = "";
    public string validityStart { get; set; } = "";
    public string validityEnd { get; set; } = "";
    public decimal value { get; set; }
    public decimal buyQty { get; set; }
    public string serviceName { get; set; } = "";
    public string status { get; set; } = "";
  }

  public class PublicMembershipPlanDto
  {
    public long id { get; set; }
    public string name { get; set; } = "";
    public decimal price { get; set; }
    public long validityMonths { get; set; }
    public string benefits { get; set; } = "";
    public string includedMatch { get; set; } = "";
    public long includedLimit { get; set; }
    public string extraDiscountMatch { get; set; } = "";
    public decimal extraDiscountPct { get; set; }
    public decimal retailDiscountPct { get; set; }
    public string status { get; set; } = "";
  }

  public class PublicWheelPrizeDto
  {
    public long id { get; set; }
    public long locationId { get; set; }
    public string label { get; set; } = "";
    public string rewardTier { get; set; } = "";
    public string prizeType { get; set; } = "";
    public decimal prizeValue { get; set; }
    public long serviceId { get; set; }
    public string colorHex { get; set; } = "";
    public string active { get; set; } = "";
  }

  public class PublicScratchPrizeDto
  {
    public long id { get; set; }
    public long locationId { get; set; }
    public string label { get; set; } = "";
    public string rewardTier { get; set; } = "";
    public string prizeType { get; set; } = "";
    public decimal prizeValue { get; set; }
    public long serviceId { get; set; }
    public string active { get; set; } = "";
  }

  public class PublicSalonBootstrapRes
  {
    public long orgId { get; set; }
    public string name { get; set; } = "";
    public string slug { get; set; } = "";
    public string brandColor { get; set; } = "";
    public string logo { get; set; } = "";
    public string bookingRules { get; set; } = "";
    public string referralRules { get; set; } = "";
    public string billSettings { get; set; } = "";
    public string publicBookingShowPrizeWheel { get; set; } = "";
    public string publicBookingShowScratchCard { get; set; } = "";
    public string walkInRewardMode { get; set; } = "";
    public string rewardWheelWeights { get; set; } = "";
    public string rewardScratchWeights { get; set; } = "";
    public string rewardCustomerTierWeights { get; set; } = "";
    public string serviceDisplaySettings { get; set; } = "";
    public long googleReviewMinRating { get; set; } = 4;
    public PublicLocationDto? location { get; set; }
    public List<PublicLocationDto> locations { get; set; } = new();
    public List<PublicServiceDto> services { get; set; } = new();
    public List<PublicStaffDto> staff { get; set; } = new();
    public List<PublicShiftDto> shifts { get; set; } = new();
    public List<PublicLeaveDto> leaves { get; set; } = new();
    public List<PublicLoyaltyProgramDto> loyaltyPrograms { get; set; } = new();
    public List<PublicQrOfferDto> qrOffers { get; set; } = new();
    public List<PublicMembershipPlanDto> membershipPlans { get; set; } = new();
    public List<PublicBusySlotDto> appointments { get; set; } = new();
    public List<PublicWheelPrizeDto> wheelSegments { get; set; } = new();
    public List<PublicScratchPrizeDto> scratchPrizes { get; set; } = new();
  }

  public class PublicLookupCustomerReq
  {
    public long locationId { get; set; }
    public string phone { get; set; } = "";
  }

  public class PublicWalkInCheckInReq
  {
    public long locationId { get; set; }
    public string name { get; set; } = "";
    public string phone { get; set; } = "";
    public string? birthday { get; set; }
  }

  public class PublicWalkInCheckInRes
  {
    public string firstName { get; set; } = "";
    public long checkInId { get; set; }
    public string tier { get; set; } = "Bronze";
    public bool scratchEligible { get; set; }
    public bool wheelEligible { get; set; }
    public long customerId { get; set; }
    public string message { get; set; } = "";
  }

  public class PublicEnsureGuestRes
  {
    public Customer customer { get; set; } = new();
  }

  public class PublicBookAppointmentReq
  {
    public long locationId { get; set; }
    public string name { get; set; } = "";
    public string phone { get; set; } = "";
    public string email { get; set; } = "";
    public long staffId { get; set; }
    public string staff { get; set; } = "";
    public string serviceIds { get; set; } = "";
    public string service { get; set; } = "";
    public string date { get; set; } = "";
    public string time { get; set; } = "";
    public long duration { get; set; }
    public string notes { get; set; } = "";
    public string referredBy { get; set; } = "";
  }

  public class PublicBookAppointmentRes
  {
    public Appointment appointment { get; set; } = new();
    public Customer customer { get; set; } = new();
  }

  public class PublicRecordWheelSpinReq
  {
    public long locationId { get; set; }
    public long customerId { get; set; }
    public long segmentId { get; set; }
    public long checkinId { get; set; }
    public long programId { get; set; }
  }

  public class PublicRecordScratchPlayReq
  {
    public long locationId { get; set; }
    public long customerId { get; set; }
    public long prizeId { get; set; }
    public long checkinId { get; set; }
    public long programId { get; set; }
  }

  public class PublicGuestRewardRes
  {
    public bool ok { get; set; }
    public bool duplicate { get; set; }
    public string label { get; set; } = "";
    public long recordId { get; set; }
    public string? error { get; set; }
  }

  public class PublicSubmitFeedbackReq
  {
    public long locationId { get; set; }
    public long customerId { get; set; }
    public string customer { get; set; } = "";
    public string staff { get; set; } = "";
    public string outlet { get; set; } = "";
    public long rating { get; set; }
    public long nps { get; set; }
    public string channel { get; set; } = "Walk-in";
    public string comment { get; set; } = "";
    public long googleReviewPrompted { get; set; }
    public long googleReviewClicked { get; set; }
  }

  public class PublicSubmitFeedbackRes
  {
    public Feedback feedback { get; set; } = new();
    public string message { get; set; } = "";
  }
}