using Krios.Models.Krios;
using Krios.Utils;
using Microsoft.Extensions.Caching.Memory;
using System.Diagnostics;
using System.Linq;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace Krios.Services.Krios
{
  public class PublicSalonService
  {
    private readonly IDbProvider dbprovider;
    private readonly OrganizationService organizationService;
    private readonly LocationService locationService;
    private readonly ServiceService serviceService;
    private readonly StaffService staffService;
    private readonly ShiftService shiftService;
    private readonly LeaveService leaveService;
    private readonly LoyaltyService loyaltyService;
    private readonly QrOfferService qrOfferService;
    private readonly MembershipPlanService membershipPlanService;
    private readonly AppointmentService appointmentService;
    private readonly WheelSegmentService wheelSegmentService;
    private readonly ScratchPrizeService scratchPrizeService;
    private readonly CustomerService customerService;
    private readonly QrCheckinService qrCheckinService;
    private readonly WheelSpinService wheelSpinService;
    private readonly ScratchPlayService scratchPlayService;
    private readonly FeedbackService feedbackService;
    private readonly LoyaltyTransactionService loyaltyTransactionService;
    private readonly QrOfferRedemptionService qrOfferRedemptionService;
    private readonly IMemoryCache memoryCache;

    private static readonly TimeSpan BootstrapCacheTtl = TimeSpan.FromSeconds(90);

    public PublicSalonService(
      IDbProvider dbprovider,
      OrganizationService organizationService,
      LocationService locationService,
      ServiceService serviceService,
      StaffService staffService,
      ShiftService shiftService,
      LeaveService leaveService,
      LoyaltyService loyaltyService,
      QrOfferService qrOfferService,
      MembershipPlanService membershipPlanService,
      AppointmentService appointmentService,
      WheelSegmentService wheelSegmentService,
      ScratchPrizeService scratchPrizeService,
      CustomerService customerService,
      QrCheckinService qrCheckinService,
      WheelSpinService wheelSpinService,
      ScratchPlayService scratchPlayService,
      FeedbackService feedbackService,
      LoyaltyTransactionService loyaltyTransactionService,
      QrOfferRedemptionService qrOfferRedemptionService,
      IMemoryCache memoryCache)
    {
      this.dbprovider = dbprovider;
      this.memoryCache = memoryCache;
      this.organizationService = organizationService;
      this.locationService = locationService;
      this.serviceService = serviceService;
      this.staffService = staffService;
      this.shiftService = shiftService;
      this.leaveService = leaveService;
      this.loyaltyService = loyaltyService;
      this.qrOfferService = qrOfferService;
      this.membershipPlanService = membershipPlanService;
      this.appointmentService = appointmentService;
      this.wheelSegmentService = wheelSegmentService;
      this.scratchPrizeService = scratchPrizeService;
      this.customerService = customerService;
      this.qrCheckinService = qrCheckinService;
      this.wheelSpinService = wheelSpinService;
      this.scratchPlayService = scratchPlayService;
      this.feedbackService = feedbackService;
      this.loyaltyTransactionService = loyaltyTransactionService;
      this.qrOfferRedemptionService = qrOfferRedemptionService;
    }

    public static string Slugify(string value)
    {
      var v = (value ?? "").ToLowerInvariant().Trim();
      v = Regex.Replace(v, @"[^a-z0-9]+", "-");
      v = Regex.Replace(v, @"^-+|-+$", "");
      if (v.Length > 60) v = v[..60];
      return v;
    }

    public async Task<(Organization org, long orgKey)> ResolveOrg(string slug)
    {
      var want = Slugify(slug);
      if (string.IsNullOrEmpty(want))
        throw new AppException(AppException.ErrorCodes.BadRequest, "Salon not found");

      // Prefer indexed slug equality; fall back to name-derived slug match only if needed.
      var bySlug = await organizationService.Select(new OrganizationSelectReq { slug = want, status = "Active" });
      var org = bySlug.FirstOrDefault(o => Slugify(o.slug) == want);
      if (org == null)
      {
        var orgs = await organizationService.Select(new OrganizationSelectReq { status = "Active" });
        org = orgs.FirstOrDefault(o =>
          Slugify(o.slug) == want || Slugify(o.name) == want || Slugify(o.slug ?? o.name) == want);
      }
      if (org == null)
        throw new AppException(AppException.ErrorCodes.UnknownOrganisation, "Salon not found");

      var orgKey = org.orgId > 0 ? org.orgId : org.id;
      TenantScope.StripOrganizationSecrets(org);
      return (org, orgKey);
    }

    private static bool ServiceActiveValue(string? active)
    {
      var v = (active ?? "").Trim();
      if (string.IsNullOrEmpty(v)) return true;
      if (string.Equals(v, "No", StringComparison.OrdinalIgnoreCase)) return false;
      if (string.Equals(v, "Inactive", StringComparison.OrdinalIgnoreCase)) return false;
      return true;
    }

    private static string CanonicalServiceActive(string? active) =>
      ServiceActiveValue(active) ? "Yes" : "No";

    private static bool ServicePublished(Service s) => ServiceActiveValue(s.active);

    private static bool StaffBookable(Staff s) =>
      string.IsNullOrWhiteSpace(s.status)
      || string.Equals(s.status, "Active", StringComparison.OrdinalIgnoreCase);

    private static bool GuestPrizeActive(string? active) =>
      !string.Equals(active?.Trim(), "No", StringComparison.OrdinalIgnoreCase);

  private static bool BootstrapPrizeInOrg(long orgKey, long rowOrgId) =>
      rowOrgId == orgKey || rowOrgId <= 0;

    private static List<T> FilterBootstrapByOutlet<T>(List<T> rows, long locId) where T : class
    {
      if (locId <= 0 || rows.Count == 0) return rows;
      return rows.Where(r =>
      {
        var prop = r.GetType().GetProperty("locationId");
        if (prop == null) return true;
        var v = Convert.ToInt64(prop.GetValue(r) ?? 0);
        return v <= 0 || v == locId;
      }).ToList();
    }

    private static PublicLocationDto MapPublicLocation(Location loc, long orgKey)
    {
      var dto = new PublicLocationDto
      {
        id = loc.id,
        orgId = loc.orgId > 0 ? loc.orgId : orgKey,
        locationId = loc.locationId > 0 ? loc.locationId : loc.id,
        status = string.IsNullOrWhiteSpace(loc.status) ? "Active" : loc.status,
        name = loc.name ?? "",
        address = loc.address ?? "",
        phone = loc.phone ?? "",
        city = loc.city ?? "",
        googleMapsUrl = loc.googleMapsUrl ?? "",
        placeId = FirstNonEmpty(loc.googlePlaceId, loc.placeId),
        googlePlaceId = FirstNonEmpty(loc.googlePlaceId, loc.placeId),
        googleReviewLink = loc.googleReviewLink ?? "",
      };
      if (loc.lat != 0 || loc.lng != 0)
      {
        dto.lat = loc.lat;
        dto.lng = loc.lng;
      }
      return dto;
    }

    private static PublicServiceDto MapPublicService(Service s)
    {
      var active = CanonicalServiceActive(s.active);
      return new PublicServiceDto
      {
        id = s.id,
        locationId = s.locationId,
        name = s.name ?? "",
        price = s.price,
        duration = s.duration,
        category = s.category ?? "",
        active = active,
        isActive = active == "Yes",
      };
    }

    private static PublicStaffDto MapPublicStaff(Staff s) => new()
    {
      id = s.id,
      locationId = s.locationId,
      name = s.name ?? "",
      role = s.role ?? "",
      outlet = s.outlet ?? "",
      serviceIds = s.serviceIds ?? "",
      workingHours = s.workingHours ?? "",
      status = s.status ?? "",
    };

    private static PublicBusySlotDto MapPublicBusySlot(Appointment a)
    {
      var status = (a.status ?? "").Trim();
      if (string.Equals(status, "Cancelled", StringComparison.OrdinalIgnoreCase)
          || string.Equals(status, "No-show", StringComparison.OrdinalIgnoreCase)
          || string.Equals(status, "Inactive", StringComparison.OrdinalIgnoreCase))
        return null!;
      return new PublicBusySlotDto
      {
        locationId = a.locationId,
        staffId = a.staffId,
        date = a.date?.ToString("yyyy-MM-dd") ?? "",
        time = a.time ?? "",
        duration = a.duration,
        status = status,
      };
    }

    private static PublicShiftDto MapPublicShift(Shift s) => new()
    {
      locationId = s.locationId,
      staffId = s.staffId,
      date = s.date?.ToString("yyyy-MM-dd") ?? "",
      startTime = s.startTime ?? "",
      endTime = s.endTime ?? "",
      splitStart = s.splitStart ?? "",
      splitEnd = s.splitEnd ?? "",
      weeklyOff = s.weeklyOff ?? "",
      status = s.status ?? "",
    };

    private static PublicLeaveDto MapPublicLeave(Leave l) => new()
    {
      locationId = l.locationId,
      staffId = l.staffId,
      fromDate = l.fromDate?.ToString("yyyy-MM-dd") ?? "",
      toDate = l.toDate?.ToString("yyyy-MM-dd") ?? "",
      status = l.status ?? "",
    };

    private static PublicLoyaltyProgramDto MapPublicLoyalty(Loyalty p) => new()
    {
      id = p.id,
      locationId = p.locationId,
      name = p.name ?? "",
      type = p.type ?? "",
      earnUnitRupees = p.earnUnitRupees,
      pointsPerUnit = p.pointsPerUnit,
      rupeesPerPoint = p.rupeesPerPoint,
      minSpend = p.minSpend,
      tier = p.tier ?? "",
      status = p.status ?? "",
    };

    private static bool QrOfferHasPublicTerms(QrOffer o)
    {
      if (!string.IsNullOrWhiteSpace(o.offerType)) return true;
      if (o.buyQty > 0) return true;
      if (!string.IsNullOrWhiteSpace(o.description)) return true;
      if (o.freeQty > 0) return true;
      if (string.Equals(o.eligibleSegment, "New customer", StringComparison.OrdinalIgnoreCase)
          && !string.IsNullOrWhiteSpace(o.title))
        return true;
      return false;
    }

    private static decimal QrOfferPublicValue(QrOffer o)
    {
      if (o.freeQty > 0) return o.freeQty;
      if (o.buyQty > 0) return o.buyQty;
      return 0;
    }

    private static PublicQrOfferDto MapPublicQrOffer(QrOffer o) => new()
    {
      id = o.id,
      locationId = o.locationId,
      title = o.title ?? "",
      description = o.description ?? "",
      offerType = o.offerType ?? "",
      eligibleSegment = o.eligibleSegment ?? "",
      validityStart = o.validityStart?.ToString("yyyy-MM-dd") ?? "",
      validityEnd = o.validityEnd?.ToString("yyyy-MM-dd") ?? "",
      value = QrOfferPublicValue(o),
      buyQty = o.buyQty,
      serviceName = o.serviceName ?? "",
      status = o.status ?? "",
    };

    private static PublicQrOfferDto SyntheticWelcomeOffer(Organization org, long locId, ReferralRulesJson rules)
    {
      var pct = rules.rewardValue > 0 ? rules.rewardValue : 10;
      var title = rules.rewardNewGuest
        ? $"Welcome — {pct:g0}% off your first visit (referral)"
        : "Welcome — new guest offer";
      var desc = rules.rewardNewGuest
        ? "Referred guests get this on their first service booking at this salon."
        : "New guests can claim this when they book or visit.";
      return new PublicQrOfferDto
      {
        id = 0,
        locationId = locId,
        title = title,
        description = desc,
        offerType = "Percentage discount",
        eligibleSegment = "New customer",
        value = pct,
        status = "Active",
      };
    }

    private static PublicMembershipPlanDto MapPublicMembershipPlan(MembershipPlan p)
    {
      if (string.IsNullOrWhiteSpace(p.name) || p.price <= 0) return null!;
      return new PublicMembershipPlanDto
      {
        id = p.id,
        name = p.name ?? "",
        price = p.price,
        validityMonths = p.validityMonths,
        benefits = p.benefits ?? "",
        includedMatch = p.includedMatch ?? "",
        includedLimit = p.includedLimit,
        extraDiscountMatch = p.extraDiscountMatch ?? "",
        extraDiscountPct = p.extraDiscountPct,
        retailDiscountPct = p.retailDiscountPct,
        status = p.status ?? "",
      };
    }

    private static PublicWheelPrizeDto MapPublicWheelPrize(WheelSegment w) => new()
    {
      id = w.id,
      locationId = w.locationId,
      label = w.label ?? "",
      rewardTier = w.rewardTier ?? "",
      prizeType = w.prizeType ?? "",
      prizeValue = w.prizeValue,
      serviceId = w.serviceId,
      colorHex = w.colorHex ?? "",
      active = w.active ?? "",
    };

    private static PublicScratchPrizeDto MapPublicScratchPrize(ScratchPrize p) => new()
    {
      id = p.id,
      locationId = p.locationId,
      label = p.label ?? "",
      rewardTier = p.rewardTier ?? "",
      prizeType = p.prizeType ?? "",
      prizeValue = p.prizeValue,
      serviceId = p.serviceId,
      active = p.active ?? "",
    };

    private static (bool scratch, bool wheel) GuestGamesForTier(string globalMode, string? tier)
    {
      if (globalMode == "off") return (false, false);
      var allowScratch = globalMode is "scratch" or "both";
      var allowWheel = globalMode is "wheel" or "both";
      var t = (tier ?? "Bronze").Trim();
      if (string.Equals(t, "Bronze", StringComparison.OrdinalIgnoreCase))
        return (allowScratch, false);
      if (string.Equals(t, "Silver", StringComparison.OrdinalIgnoreCase))
        return (allowScratch, allowWheel);
      return (false, allowWheel);
    }

    private static string FirstName(string? full)
    {
      var name = (full ?? "").Trim();
      if (name.Length == 0) return "";
      var parts = name.Split(' ', StringSplitOptions.RemoveEmptyEntries);
      return parts.Length > 0 ? parts[0] : name;
    }

    private static string NormalizeGuestGameGlobalMode(string? showWheel, string? showScratch, string? walkInMode)
    {
      var raw = (walkInMode ?? "").Trim().ToLowerInvariant();
      if (raw is "off" or "scratch" or "wheel" or "both") return raw;
      var wheel = !string.Equals(showWheel?.Trim(), "No", StringComparison.OrdinalIgnoreCase);
      var scratch = !string.Equals(showScratch?.Trim(), "No", StringComparison.OrdinalIgnoreCase);
      if (!wheel && !scratch) return "off";
      if (wheel && scratch) return "both";
      if (scratch) return "scratch";
      return "wheel";
    }

    private static readonly string[] GuestTierOrder = { "Bronze", "Silver", "Gold", "Platinum" };

    private static int GuestTierRank(string? tier)
    {
      var want = (tier ?? "Bronze").Trim();
      for (var i = 0; i < GuestTierOrder.Length; i++)
      {
        if (string.Equals(GuestTierOrder[i], want, StringComparison.OrdinalIgnoreCase))
          return i;
      }
      return 0;
    }

    private static void EnsureGuestMayWinPrize(string guestTier, string? prizeTier)
    {
      var prize = string.IsNullOrWhiteSpace(prizeTier) ? "Bronze" : prizeTier.Trim();
      if (GuestTierRank(prize) > GuestTierRank(guestTier))
        throw new AppException(AppException.ErrorCodes.BadRequest, "This prize is not available for your loyalty tier");
    }

    private static string NormalizeAppointmentTime(string? raw)
    {
      if (string.IsNullOrWhiteSpace(raw))
        throw new AppException(AppException.ErrorCodes.BadRequest, "Choose a booking time");
      if (TimeSpan.TryParse(raw.Trim(), out var parsed))
        return parsed.ToString(@"hh\:mm");
      if (DateTime.TryParse(raw.Trim(), out var clock))
        return clock.TimeOfDay.ToString(@"hh\:mm");
      throw new AppException(AppException.ErrorCodes.BadRequest, "Choose a valid booking time");
    }

    public async Task<PublicSalonBootstrapRes> Bootstrap(string slug, long locationId)
    {
      var cacheKey = $"public-bootstrap:{Slugify(slug)}:{locationId}";
      if (memoryCache.TryGetValue(cacheKey, out PublicSalonBootstrapRes? cached) && cached != null)
        return cached;

      var built = await BuildBootstrap(slug, locationId);
      memoryCache.Set(cacheKey, built, BootstrapCacheTtl);
      return built;
    }

    private async Task<PublicSalonBootstrapRes> BuildBootstrap(string slug, long locationId)
    {
      var sw = Stopwatch.StartNew();
      var (org, orgKey) = await ResolveOrg(slug);
      var resolveMs = sw.ElapsedMilliseconds;

      // Load catalogue + calendar in one wave (avoid sequential N round-trips).
      var locationTask = locationService.Select(new LocationSelectReq { orgId = orgKey });
      var serviceTask = serviceService.Select(new ServiceSelectReq { orgId = orgKey });
      var staffTask = staffService.Select(new StaffSelectReq { orgId = orgKey });
      var shiftTask = shiftService.Select(new ShiftSelectReq { orgId = orgKey });
      var leaveTask = leaveService.Select(new LeaveSelectReq { orgId = orgKey });
      var loyaltyTask = loyaltyService.Select(new LoyaltySelectReq { orgId = orgKey });
      var qrOfferTask = qrOfferService.Select(new QrOfferSelectReq { orgId = orgKey });
      var planTask = membershipPlanService.Select(new MembershipPlanSelectReq { orgId = orgKey });
      var wheelTask = wheelSegmentService.Select(new WheelSegmentSelectReq { orgId = orgKey });
      var scratchTask = scratchPrizeService.Select(new ScratchPrizeSelectReq { orgId = orgKey });
      await Task.WhenAll(locationTask, serviceTask, staffTask, shiftTask, leaveTask, loyaltyTask, qrOfferTask, planTask, wheelTask, scratchTask);

      var locations = (await locationTask)
        .Where(l => string.Equals(l.status, "Inactive", StringComparison.OrdinalIgnoreCase) == false)
        .ToList();

      Location? loc = null;
      if (locationId > 0)
        loc = locations.FirstOrDefault(l => l.id == locationId || l.locationId == locationId);
      loc ??= locations.FirstOrDefault();

      var locId = loc != null ? (loc.locationId > 0 ? loc.locationId : loc.id) : 0L;

      var services = (await serviceTask).Where(ServicePublished).ToList();
      if (loc != null)
      {
        var atLoc = services.Where(s => s.locationId <= 0 || s.locationId == locId).ToList();
        if (atLoc.Count > 0) services = atLoc;
      }

      var staff = (await staffTask).Where(StaffBookable).ToList();
      if (loc != null)
      {
        var atLoc = staff.Where(s => s.locationId <= 0 || s.locationId == locId).ToList();
        if (atLoc.Count > 0) staff = atLoc;
      }

      // Public booking calendar only needs ~6 weeks of busy slots (not 120 days + service names).
      var today = SalonClock.Today();
      var horizon = today.AddDays(45);
      var appts = await appointmentService.Select(new AppointmentSelectReq
      {
        orgId = orgKey,
        locationId = locId > 0 ? locId : 0,
        dateFrom = today,
        dateTo = horizon,
        fillServiceNames = false,
      });
      var parallelMs = sw.ElapsedMilliseconds;

      var res = new PublicSalonBootstrapRes
      {
        orgId = orgKey,
        name = org.name,
        slug = org.slug,
        brandColor = org.brandColor,
        logo = org.logo,
        bookingRules = org.bookingRules,
        referralRules = org.referralRules,
        billSettings = org.billSettings,
        publicBookingShowPrizeWheel = org.publicBookingShowPrizeWheel,
        publicBookingShowScratchCard = org.publicBookingShowScratchCard,
        walkInRewardMode = NormalizeGuestGameGlobalMode(org.publicBookingShowPrizeWheel, org.publicBookingShowScratchCard, org.walkInRewardMode),
        rewardWheelWeights = org.rewardWheelWeights ?? "",
        rewardScratchWeights = org.rewardScratchWeights ?? "",
        rewardCustomerTierWeights = org.rewardCustomerTierWeights ?? "",
        googleReviewMinRating = OrganizationService.NormalizeGoogleReviewMinRating(org.googleReviewMinRating),
        location = loc != null ? MapPublicLocation(loc, orgKey) : null,
        locations = locations.Select(l => MapPublicLocation(l, orgKey)).ToList(),
        services = services.Select(MapPublicService).ToList(),
        staff = staff.Select(MapPublicStaff).ToList(),
        shifts = FilterBootstrapByOutlet((await shiftTask).Select(MapPublicShift).ToList(), locId),
        leaves = FilterBootstrapByOutlet((await leaveTask).Select(MapPublicLeave).ToList(), locId),
        loyaltyPrograms = (await loyaltyTask).Select(MapPublicLoyalty).ToList(),
        qrOffers = (await qrOfferTask)
          .Where(o => string.Equals(o.status, "Active", StringComparison.OrdinalIgnoreCase))
          .Where(o => !string.IsNullOrWhiteSpace(o.title))
          .Where(o => locId <= 0 || o.locationId <= 0 || o.locationId == locId)
          .Where(QrOfferHasPublicTerms)
          .Select(MapPublicQrOffer)
          .ToList(),
        membershipPlans = (await planTask)
          .Where(p => string.Equals(p.status, "Active", StringComparison.OrdinalIgnoreCase))
          .Where(p => !string.IsNullOrWhiteSpace(p.name) && p.price > 0)
          .Select(MapPublicMembershipPlan)
          .Where(p => p != null)
          .ToList()!,
        appointments = appts
          .Select(MapPublicBusySlot)
          .Where(a => a != null)
          .ToList()!,
        wheelSegments = (await wheelTask)
          .Where(w => BootstrapPrizeInOrg(orgKey, w.orgId) && GuestPrizeActive(w.active))
          .Select(MapPublicWheelPrize)
          .ToList(),
        scratchPrizes = (await scratchTask)
          .Where(p => BootstrapPrizeInOrg(orgKey, p.orgId) && GuestPrizeActive(p.active))
          .Select(MapPublicScratchPrize)
          .ToList(),
      };
      if (!res.qrOffers.Any(o =>
            string.Equals(o.eligibleSegment, "New customer", StringComparison.OrdinalIgnoreCase)))
      {
        var rules = ParseReferralRules(org);
        res.qrOffers.Insert(0, SyntheticWelcomeOffer(org, locId, rules));
      }
      Trace.WriteLine(
        $"public-bootstrap slug={slug} loc={locationId} resolveMs={resolveMs} totalMs={sw.ElapsedMilliseconds} parallelWaitMs={parallelMs}");
      return res;
    }

    public async Task<CustomerPosLookupRes> LookupCustomer(string slug, PublicLookupCustomerReq req)
    {
      var (_, orgKey) = await ResolveOrg(slug);
      return await customerService.LookupProfileOnly(new CustomerPosLookupReq
      {
        orgId = orgKey,
        locationId = req.locationId,
        phone = req.phone,
      });
    }

    public async Task<PublicEnsureGuestRes> EnsureGuestCustomer(string slug, PublicWalkInCheckInReq req)
    {
      var (_, orgKey) = await ResolveOrg(slug);
      var locations = await locationService.Select(new LocationSelectReq { orgId = orgKey });
      var loc = locations.FirstOrDefault(l => l.id == req.locationId || l.locationId == req.locationId)
        ?? throw new AppException(AppException.ErrorCodes.BadRequest, "Outlet not found");
      var locId = loc.locationId > 0 ? loc.locationId : loc.id;

      using IDb db = await dbprovider.GetDb();
      await db.Connect();
      var customer = await UpsertPublicGuestCustomer(db, orgKey, locId, loc.name ?? "", req.name, req.phone, req.birthday);
      return new PublicEnsureGuestRes { customer = customer };
    }

    public async Task<PublicWalkInCheckInRes> WalkInCheckIn(string slug, PublicWalkInCheckInReq req)
    {
      var (org, orgKey) = await ResolveOrg(slug);
      var locations = await locationService.Select(new LocationSelectReq { orgId = orgKey });
      var loc = locations.FirstOrDefault(l =>
        l.id == req.locationId || l.locationId == req.locationId)
        ?? throw new AppException(AppException.ErrorCodes.BadRequest, "Outlet not found");

      var locId = loc.locationId > 0 ? loc.locationId : loc.id;
      var outletName = loc.name ?? "";

      using IDb db = await dbprovider.GetDb();
      await db.Connect();
      var customer = await UpsertPublicGuestCustomer(db, orgKey, locId, outletName, req.name, req.phone, req.birthday);

      var checkin = new QrCheckin
      {
        orgId = orgKey,
        locationId = locId,
        customerId = customer.id,
        customer = customer.name,
        phone = customer.phone,
        status = "Approved",
        verification = "Public walk-in",
        rewardEarned = "Checked in",
        visitAt = SalonClock.Stamp(),
        createdby = "system",
        updatedby = "system",
      };
      await qrCheckinService.InsertTransaction(db, checkin);
      checkin.orgId = orgKey;

      var visits = customer.totalVisits + 1;
      customer.totalVisits = visits;
      customer.lastVisit = SalonClock.Today();
      await customerService.UpdateTransaction(db, customer);

      var guestMode = NormalizeGuestGameGlobalMode(org.publicBookingShowPrizeWheel, org.publicBookingShowScratchCard, org.walkInRewardMode);
      var games = GuestGameRules.ForTier(guestMode, customer.tier, org.rewardCustomerTierWeights);

      return new PublicWalkInCheckInRes
      {
        firstName = FirstName(customer.name),
        checkInId = checkin.id,
        tier = string.IsNullOrWhiteSpace(customer.tier) ? "Bronze" : customer.tier.Trim(),
        scratchEligible = games.scratch,
        wheelEligible = games.wheel,
        customerId = customer.id,
        message = "Checked in",
      };
    }

    public async Task<PublicBookAppointmentRes> BookAppointment(string slug, PublicBookAppointmentReq req)
    {
      if (req == null)
        throw new AppException(AppException.ErrorCodes.BadRequest, "Booking details are required");
      if (req.locationId <= 0)
        throw new AppException(AppException.ErrorCodes.BadRequest, "Choose an outlet");
      if (string.IsNullOrWhiteSpace(req.name))
        throw new AppException(AppException.ErrorCodes.BadRequest, "Enter your name");
      if (string.IsNullOrWhiteSpace(req.phone))
        throw new AppException(AppException.ErrorCodes.BadRequest, "Enter your phone number");
      if (string.IsNullOrWhiteSpace(req.date) || !DateTime.TryParse(req.date, out var apptDay))
        throw new AppException(AppException.ErrorCodes.BadRequest, "Choose a booking date");
      if (string.IsNullOrWhiteSpace(req.serviceIds) && string.IsNullOrWhiteSpace(req.service))
        throw new AppException(AppException.ErrorCodes.BadRequest, "Choose at least one service");

      var (org, orgKey) = await ResolveOrg(slug);
      var locations = await locationService.Select(new LocationSelectReq { orgId = orgKey });
      var loc = locations.FirstOrDefault(l => l.id == req.locationId || l.locationId == req.locationId)
        ?? throw new AppException(AppException.ErrorCodes.BadRequest, "Outlet not found");
      var locId = loc.locationId > 0 ? loc.locationId : loc.id;

      var staffId = req.staffId;
      var staffName = req.staff?.Trim() ?? "";
      if (staffId <= 0 && !string.IsNullOrWhiteSpace(staffName))
      {
        var staffRows = await staffService.Select(new StaffSelectReq { orgId = orgKey });
        var match = staffRows.FirstOrDefault(s =>
          string.Equals(s.name?.Trim(), staffName, StringComparison.OrdinalIgnoreCase));
        if (match != null)
          staffId = match.id;
      }

      var serviceLabel = (req.service ?? "").Trim();
      var time = NormalizeAppointmentTime(req.time);
      var duration = req.duration > 0 ? req.duration : 30;

      using IDb db = await dbprovider.GetDb();
      await db.Connect();
      await db.BeginTransaction();
      try
      {
        var matches = await customerService.FindAllByPhone(db, orgKey, req.phone.Trim());
        Customer? customer = matches.FirstOrDefault(c => c.locationId == locId);
        if (customer == null)
          customer = new Customer
          {
            orgId = orgKey,
            locationId = locId,
            name = req.name.Trim(),
            phone = req.phone.Trim(),
            email = string.IsNullOrWhiteSpace(req.email) ? "" : req.email.Trim(),
            outlet = loc.name ?? "",
            tier = "Bronze",
            createdby = "system",
            updatedby = "system",
          };

        if (customer.id > 0)
        {
          customer.orgId = orgKey;
          customer.locationId = locId;
          customer.name = req.name.Trim();
          customer.outlet = loc.name ?? "";
          if (!string.IsNullOrWhiteSpace(req.email))
            customer.email = req.email.Trim();
          await customerService.UpdateTransaction(db, customer);
        }
        else
        {
          await customerService.InsertTransaction(db, customer);
          customer.orgId = orgKey;
          customer.locationId = locId;
        }

        var appt = new Appointment
        {
          orgId = orgKey,
          locationId = locId,
          customerId = customer.id,
          customer = customer.name,
          staffId = staffId,
          staff = staffName,
          serviceIds = req.serviceIds ?? "",
          service = serviceLabel,
          serviceName = serviceLabel,
          outlet = loc.name ?? "",
          date = apptDay.Date,
          time = time,
          duration = duration,
          status = "Confirmed",
          source = "Customer App",
          notes = req.notes ?? "",
          createdby = "system",
          updatedby = "system",
        };

        if (!string.IsNullOrWhiteSpace(req.serviceIds))
        {
          var first = req.serviceIds.Split(',', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault();
          if (long.TryParse(first, out var sid)) appt.serviceId = sid;
        }

        await appointmentService.InsertTransaction(db, appt);
        appt.orgId = orgKey;

        await TryApplyReferralOnBookAsync(db, org, orgKey, locId, customer, appt, req.referredBy);

        await db.CommitTransaction();
        return new PublicBookAppointmentRes { appointment = appt, customer = customer };
      }
      catch
      {
        await db.RollbackTransaction();
        throw;
      }
    }

    public async Task<PublicGuestRewardRes> RecordWheelSpin(string slug, PublicRecordWheelSpinReq req)
    {
      var (_, orgKey) = await ResolveOrg(slug);
      if (req.customerId <= 0 || req.segmentId <= 0)
        throw new AppException(AppException.ErrorCodes.BadRequest, "Invalid spin request");

      var customers = await customerService.Select(new CustomerSelectReq { id = req.customerId, orgId = orgKey });
      var customer = customers.FirstOrDefault()
        ?? throw new AppException(AppException.ErrorCodes.BadRequest, "Customer not found");

      var segments = await wheelSegmentService.Select(new WheelSegmentSelectReq { id = req.segmentId, orgId = orgKey });
      var segment = segments.FirstOrDefault()
        ?? throw new AppException(AppException.ErrorCodes.BadRequest, "Prize not found");
      EnsureGuestMayWinPrize(customer.tier, segment.rewardTier);

      var spins = await wheelSpinService.Select(new WheelSpinSelectReq { orgId = orgKey, customerId = req.customerId });
      var today = SalonClock.Today();
      var prior = spins.FirstOrDefault(s => s.createdAt?.Date == today);
      if (prior != null)
      {
        return new PublicGuestRewardRes
        {
          ok = false,
          duplicate = true,
          label = prior.label ?? "",
          recordId = prior.id,
          error = "Already spun today",
        };
      }

      var prizeType = segment.prizeType ?? "";
      var status = prizeType.Equals("Bonus points", StringComparison.OrdinalIgnoreCase)
        || prizeType.Equals("No prize", StringComparison.OrdinalIgnoreCase)
        ? "Completed"
        : "Pending";

      var spin = new WheelSpin
      {
        orgId = orgKey,
        locationId = req.locationId > 0 ? req.locationId : customer.locationId,
        customerId = customer.id,
        programId = req.programId > 0 ? req.programId : segment.programId,
        segmentId = segment.id,
        rewardType = prizeType,
        rewardValue = segment.prizeValue,
        label = segment.label ?? "",
        source = "public",
        referenceId = req.checkinId > 0 ? req.checkinId : 0,
        checkinId = req.checkinId,
        status = status,
        createdAt = today,
        createdby = "public",
        updatedby = "public",
      };
      spin = await wheelSpinService.Insert(spin);

      return new PublicGuestRewardRes { ok = true, label = spin.label, recordId = spin.id };
    }

    public async Task<PublicGuestRewardRes> RecordScratchPlay(string slug, PublicRecordScratchPlayReq req)
    {
      var (_, orgKey) = await ResolveOrg(slug);
      if (req.customerId <= 0 || req.prizeId <= 0)
        throw new AppException(AppException.ErrorCodes.BadRequest, "Invalid scratch request");

      var customers = await customerService.Select(new CustomerSelectReq { id = req.customerId, orgId = orgKey });
      var customer = customers.FirstOrDefault()
        ?? throw new AppException(AppException.ErrorCodes.BadRequest, "Customer not found");

      var prizes = await scratchPrizeService.Select(new ScratchPrizeSelectReq { id = req.prizeId, orgId = orgKey });
      var prize = prizes.FirstOrDefault()
        ?? throw new AppException(AppException.ErrorCodes.BadRequest, "Prize not found");
      EnsureGuestMayWinPrize(customer.tier, prize.rewardTier);

      var plays = await scratchPlayService.Select(new ScratchPlaySelectReq { orgId = orgKey, customerId = req.customerId });
      var today = SalonClock.Today();
      var prior = plays.FirstOrDefault(p => p.createdAt?.Date == today);
      if (prior != null)
      {
        return new PublicGuestRewardRes
        {
          ok = false,
          duplicate = true,
          label = prior.label ?? "",
          recordId = prior.id,
          error = "Already scratched today",
        };
      }

      var prizeType = prize.prizeType ?? "";
      var status = prizeType.Equals("Bonus points", StringComparison.OrdinalIgnoreCase)
        || prizeType.Equals("No prize", StringComparison.OrdinalIgnoreCase)
        ? "Completed"
        : "Pending";

      var play = new ScratchPlay
      {
        orgId = orgKey,
        locationId = req.locationId > 0 ? req.locationId : customer.locationId,
        customerId = customer.id,
        programId = req.programId > 0 ? req.programId : prize.programId,
        prizeId = prize.id,
        rewardType = prizeType,
        rewardValue = prize.prizeValue,
        label = prize.label ?? "",
        source = "public",
        referenceId = req.checkinId > 0 ? req.checkinId : 0,
        checkinId = req.checkinId,
        status = status,
        createdAt = today,
        createdby = "public",
        updatedby = "public",
      };
      play = await scratchPlayService.Insert(play);

      return new PublicGuestRewardRes { ok = true, label = play.label, recordId = play.id };
    }

    public async Task<PublicSubmitFeedbackRes> SubmitFeedback(string slug, PublicSubmitFeedbackReq req)
    {
      var (_, orgKey) = await ResolveOrg(slug);
      if (req.rating < 1)
        throw new AppException(AppException.ErrorCodes.BadRequest, "Rating is required");

      if (req.customerId > 0)
      {
        var customers = await customerService.Select(new CustomerSelectReq { id = req.customerId, orgId = orgKey });
        if (customers.Count == 0)
          throw new AppException(AppException.ErrorCodes.BadRequest, "Customer not found");
      }

      var locId = req.locationId;
      if (locId <= 0 && req.customerId > 0)
      {
        var customers = await customerService.Select(new CustomerSelectReq { id = req.customerId, orgId = orgKey });
        locId = customers.FirstOrDefault()?.locationId ?? 0;
      }

      var feedback = new Feedback
      {
        orgId = orgKey,
        locationId = locId,
        customer = string.IsNullOrWhiteSpace(req.customer) ? "Walk-in guest" : req.customer.Trim(),
        staff = req.staff?.Trim() ?? "",
        outlet = req.outlet?.Trim() ?? "",
        date = SalonClock.Today(),
        rating = req.rating,
        nps = req.nps > 0 ? req.nps : Math.Min(10, req.rating * 2),
        channel = string.IsNullOrWhiteSpace(req.channel) ? "Walk-in" : req.channel.Trim(),
        status = "New",
        comment = req.comment?.Trim() ?? "",
        googleReviewPrompted = req.googleReviewPrompted,
        googleReviewClicked = req.googleReviewClicked,
        createdby = "public",
        updatedby = "public",
      };
      feedback = await feedbackService.Insert(feedback);
      return new PublicSubmitFeedbackRes { feedback = feedback, message = "Thanks for your feedback" };
    }

    public async Task<bool> MarkGoogleReviewClicked(string slug, GoogleReviewClickReq req)
    {
      var (_, orgKey) = await ResolveOrg(slug);
      if (req.feedbackId <= 0)
        throw new AppException(AppException.ErrorCodes.BadRequest, "Feedback is required");
      var rows = await feedbackService.Select(new FeedbackSelectReq { id = req.feedbackId, orgId = orgKey });
      if (rows.Count == 0)
        throw new AppException(AppException.ErrorCodes.BadRequest, "Feedback not found");
      return await feedbackService.MarkGoogleReviewClicked(req.feedbackId, orgKey);
    }

    private static string FirstNonEmpty(params string?[] values)
    {
      foreach (var value in values)
      {
        var trimmed = (value ?? "").Trim();
        if (trimmed.Length > 0) return trimmed;
      }
      return "";
    }

    public async Task<CustomerValidateWalkInCodeRes> ValidateWalkInCode(string slug, CustomerValidateWalkInCodeReq req)
    {
      var (org, orgKey) = await ResolveOrg(slug);
      req.orgId = orgKey;
      var res = await customerService.ValidateWalkInCode(req);
      if (res.ok && res.kind == "referral")
        await AttachGuestOfferPreview(org, orgKey, 0, res);
      return res;
    }

    private async Task AttachGuestOfferPreview(Organization org, long orgKey, long locId, CustomerValidateWalkInCodeRes res)
    {
      var offers = await qrOfferService.Select(new QrOfferSelectReq { orgId = orgKey });
      var match = offers
        .Where(o => string.Equals(o.status, "Active", StringComparison.OrdinalIgnoreCase))
        .Where(o => string.Equals(o.eligibleSegment, "New customer", StringComparison.OrdinalIgnoreCase))
        .Where(o => !string.IsNullOrWhiteSpace(o.title))
        .Where(o => locId <= 0 || o.locationId <= 0 || o.locationId == locId)
        .OrderBy(o => o.id)
        .FirstOrDefault();
      if (match != null)
      {
        res.guestOfferTitle = match.title ?? "";
        res.guestOfferSegment = match.eligibleSegment ?? "New customer";
        return;
      }
      var rules = ParseReferralRules(org);
      var synth = SyntheticWelcomeOffer(org, locId, rules);
      res.guestOfferTitle = synth.title;
      res.guestOfferSegment = synth.eligibleSegment;
    }

    private sealed class ReferralRulesJson
    {
      public bool enabled { get; set; } = true;
      public string rewardType { get; set; } = "percentage";
      public decimal rewardValue { get; set; } = 10;
      public long serviceId { get; set; }
      public bool rewardNewGuest { get; set; }
    }

    private static ReferralRulesJson ParseReferralRules(Organization org)
    {
      var rules = new ReferralRulesJson();
      if (string.IsNullOrWhiteSpace(org.referralRules)) return rules;
      try
      {
        var parsed = JsonSerializer.Deserialize<ReferralRulesJson>(org.referralRules);
        if (parsed != null) return parsed;
      }
      catch
      {
        /* use defaults */
      }
      return rules;
    }

    private static string NormalizeReferralCode(string? value) =>
      (value ?? "").Trim().TrimStart('#').ToUpperInvariant();

    private static bool AppointmentBlocksReferral(Appointment a)
    {
      var status = (a.status ?? "").Trim();
      if (string.Equals(status, "Cancelled", StringComparison.OrdinalIgnoreCase)
          || string.Equals(status, "No-show", StringComparison.OrdinalIgnoreCase)
          || string.Equals(status, "Inactive", StringComparison.OrdinalIgnoreCase))
        return false;
      return !string.IsNullOrWhiteSpace(a.serviceIds) || !string.IsNullOrWhiteSpace(a.service);
    }

    private async Task TryApplyReferralOnBookAsync(
      IDb db,
      Organization org,
      long orgKey,
      long locId,
      Customer customer,
      Appointment appt,
      string? referredByCode)
    {
      var code = NormalizeReferralCode(referredByCode);
      if (code.Length < 4) return;
      if (!string.IsNullOrWhiteSpace(customer.referredBy)) return;
      var rules = ParseReferralRules(org);
      if (!rules.enabled) return;

      var orgCustomers = await customerService.SelectTransaction(db, new CustomerSelectReq { orgId = orgKey });
      var referrer = orgCustomers.FirstOrDefault(c =>
        NormalizeReferralCode(c.referralCode) == code
        || string.Equals(CustomerService.ReferralCodeFor(c.name, c.phone), code, StringComparison.OrdinalIgnoreCase));
      if (referrer == null || referrer.id == customer.id) return;
      if (customer.totalVisits > 0) return;

      var appts = await appointmentService.SelectTransaction(db, new AppointmentSelectReq { orgId = orgKey });
      foreach (var a in appts)
      {
        if (a.id == appt.id) continue;
        if (a.customerId != customer.id) continue;
        if (AppointmentBlocksReferral(a)) return;
      }

      customer.referredBy = code;
      await customerService.UpdateTransaction(db, customer);

      await IssueReferralRewardSpinAsync(db, orgKey, locId, rules, referrer, customer);
      if (rules.rewardNewGuest)
      {
        await IssueReferralRewardSpinAsync(db, orgKey, locId, rules, customer, customer);
        await IssueNewGuestWelcomeOfferAsync(db, orgKey, locId, customer);
      }
    }

    private async Task<Customer> UpsertPublicGuestCustomer(
      IDb db,
      long orgKey,
      long locId,
      string outletName,
      string name,
      string phone,
      string? birthday)
    {
      var matches = await customerService.FindAllByPhone(db, orgKey, phone.Trim());
      var customer = matches.FirstOrDefault(c => c.locationId == locId);
      if (customer == null)
      {
        customer = new Customer
        {
          orgId = orgKey,
          locationId = locId,
          name = name.Trim(),
          phone = phone.Trim(),
          outlet = outletName,
          tier = "Bronze",
          points = 0,
          totalVisits = 0,
          stampsCurrent = 0,
          createdby = "system",
          updatedby = "system",
        };
        if (!string.IsNullOrWhiteSpace(birthday) && DateTime.TryParse(birthday, out var bday))
          customer.birthday = bday;
        await customerService.InsertTransaction(db, customer);
        customer.orgId = orgKey;
        customer.locationId = locId;
        return customer;
      }

      customer.orgId = orgKey;
      customer.locationId = locId;
      customer.name = string.IsNullOrWhiteSpace(name) ? customer.name : name.Trim();
      customer.outlet = outletName;
      if (!string.IsNullOrWhiteSpace(birthday) && DateTime.TryParse(birthday, out var parsed))
        customer.birthday = parsed;
      await customerService.UpdateTransaction(db, customer);
      return customer;
    }

    private async Task IssueNewGuestWelcomeOfferAsync(IDb db, long orgKey, long locId, Customer guest)
    {
      var offers = await qrOfferService.SelectTransaction(db, new QrOfferSelectReq { orgId = orgKey });
      var offer = offers
        .Where(o => string.Equals(o.status, "Active", StringComparison.OrdinalIgnoreCase))
        .Where(o => !string.IsNullOrWhiteSpace(o.title))
        .Where(o => string.Equals(o.eligibleSegment, "New customer", StringComparison.OrdinalIgnoreCase))
        .Where(o => o.locationId <= 0 || o.locationId == locId)
        .OrderBy(o => o.id)
        .FirstOrDefault();
      if (offer == null) return;

      var existing = await qrOfferRedemptionService.SelectTransaction(db, new QrOfferRedemptionSelectReq
      {
        orgId = orgKey,
        customerId = guest.id,
      });
      if (existing.Any(r => r.offerId == offer.id && string.Equals(r.status, "Issued", StringComparison.OrdinalIgnoreCase)))
        return;

      var redemption = new QrOfferRedemption
      {
        orgId = orgKey,
        locationId = locId,
        offerId = offer.id,
        customerId = guest.id,
        status = "Issued",
        offerTitle = offer.title ?? "",
        offerType = offer.offerType ?? "",
        issuedAt = SalonClock.TodayIso(),
      };
      await qrOfferRedemptionService.InsertTransaction(db, redemption);
    }

    private async Task IssueReferralRewardSpinAsync(
      IDb db,
      long orgKey,
      long locId,
      ReferralRulesJson rules,
      Customer winner,
      Customer guest)
    {
      var referenceId = guest.id * 10 + (winner.id == guest.id ? 1 : 0);
      var spins = await wheelSpinService.SelectTransaction(db, new WheelSpinSelectReq { orgId = orgKey, customerId = winner.id });
      if (spins.Any(s =>
            string.Equals(s.source, "referral", StringComparison.OrdinalIgnoreCase)
            && s.referenceId == referenceId))
        return;

      var prizeType = string.Equals(rules.rewardType, "points", StringComparison.OrdinalIgnoreCase)
        ? "Bonus points"
        : string.Equals(rules.rewardType, "flat", StringComparison.OrdinalIgnoreCase)
          ? "Flat discount"
          : string.Equals(rules.rewardType, "free-service", StringComparison.OrdinalIgnoreCase)
            ? "Free service"
            : "Percentage discount";
      var prizeValue = string.Equals(rules.rewardType, "free-service", StringComparison.OrdinalIgnoreCase)
        ? rules.serviceId
        : (long)Math.Round(rules.rewardValue);
      var label = $"Referral · {prizeType} {prizeValue}";

      if (string.Equals(rules.rewardType, "points", StringComparison.OrdinalIgnoreCase))
      {
        await IssueReferralPointsAsync(db, orgKey, locId, winner, referenceId, rules, label);
        return;
      }

      var spin = new WheelSpin
      {
        orgId = orgKey,
        locationId = locId,
        customerId = winner.id,
        rewardType = prizeType,
        rewardValue = prizeValue,
        label = label,
        source = "referral",
        referenceId = referenceId,
        status = "Pending",
        createdAt = SalonClock.Today(),
        createdby = "system",
        updatedby = "system",
      };
      try
      {
        await wheelSpinService.InsertTransaction(db, spin);
      }
      catch
      {
        // Unique index ux_wheel_spins_referral_ref — reward already issued for this guest.
      }
    }

    private async Task IssueReferralPointsAsync(
      IDb db,
      long orgKey,
      long locId,
      Customer winner,
      long referenceId,
      ReferralRulesJson rules,
      string label)
    {
      var txs = await loyaltyTransactionService.SelectTransaction(db, new LoyaltyTransactionSelectReq
      {
        orgId = orgKey,
        customerId = winner.id,
      });
      if (txs.Any(t =>
            string.Equals(t.source, "referral", StringComparison.OrdinalIgnoreCase)
            && t.referenceId == referenceId))
        return;

      var before = await LoyaltyTransactionService.GetCustomerPoints(db, winner.id);
      var points = (long)Math.Round(rules.rewardValue);
      var tx = new LoyaltyTransaction
      {
        orgId = orgKey,
        locationId = locId,
        customerId = winner.id,
        type = "Earn",
        points = points,
        source = "referral",
        referenceId = referenceId,
        balanceBefore = before,
        balanceAfter = before + points,
        reason = label,
        status = "Active",
        createdby = "system",
        updatedby = "system",
      };
      await loyaltyTransactionService.InsertTransaction(db, tx);
    }
  }
}