using Krios.Models.Krios;
using Krios.Utils;


namespace Krios.Services.Krios
{
    public class GooglePlaceDetailsService
    {
        private readonly LocationService locationService;
        private readonly FranchiseService franchiseService;
        private readonly GooglePlacesClient placesClient;
        private readonly IHttpContextAccessor httpContextAccessor;

        public GooglePlaceDetailsService(
            LocationService locationService,
            FranchiseService franchiseService,
            GooglePlacesClient placesClient,
            IHttpContextAccessor httpContextAccessor)
        {
            this.locationService = locationService;
            this.franchiseService = franchiseService;
            this.placesClient = placesClient;
            this.httpContextAccessor = httpContextAccessor;
        }

        public async Task<GooglePlaceDetailsRes> GetForOutlet(GooglePlaceDetailsReq req)
        {
            var current = httpContextAccessor.HttpContext.GetCurrentUser();
            var orgId = req.orgId > 0 ? req.orgId : current.OrgId;
            if (orgId <= 0)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Organisation is required.");
            if (!current.IsSuperAdmin && current.OrgId > 0 && current.OrgId != orgId)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Cannot load Google reviews for another organisation.");
            if (req.locationId <= 0)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Pick an outlet.");

            var locations = await locationService.Select(new LocationSelectReq { orgId = orgId, locationId = req.locationId });
            var location = locations.FirstOrDefault()
                ?? (await locationService.Select(new LocationSelectReq { orgId = orgId }))
                    .FirstOrDefault(l => l.id == req.locationId || l.locationId == req.locationId);
            if (location == null || location.orgId != orgId)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Outlet not found in this organisation.");

            var franchises = await franchiseService.Select(new FranchiseSelectReq { orgId = orgId, locationId = location.locationId > 0 ? location.locationId : location.id });
            var franchise = franchises.FirstOrDefault();
            var placeId = FirstNonEmpty(franchise?.googlePlaceId, location.googlePlaceId, location.placeId);
            var reviewLink = FirstNonEmpty(franchise?.googleReviewLink, location.googleReviewLink);

            var details = await placesClient.GetPlaceDetails(placeId, req.refresh);
            details.reviewUrl = GooglePlacesClient.WriteReviewUrl(placeId, reviewLink);
            if (string.IsNullOrWhiteSpace(details.mapsUrl))
                details.mapsUrl = FirstNonEmpty(location.googleMapsUrl, details.reviewUrl);
            return details;
        }

        public static string FirstNonEmpty(params string?[] values)
        {
            foreach (var value in values)
            {
                var trimmed = (value ?? "").Trim();
                if (trimmed.Length > 0) return trimmed;
            }
            return "";
        }
    }
}
