using System.Net.Http.Headers;
using System.Text.Json;
using Krios.Models.Krios;
using Krios.Utils;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;

namespace Krios.Services.Krios
{
    public class GooglePlacesClient
    {
        public const string FieldMask = "rating,userRatingCount,reviews,googleMapsUri";
        public const string MissingKeyMessage =
            "Google Places API key is not configured on the server. Set GooglePlaces:ApiKey (or environment variable GooglePlaces__ApiKey).";
        public const string MissingPlaceMessage =
            "This outlet has no Google Place ID. Add it on the Outlets screen.";

        private readonly HttpClient http;
        private readonly GooglePlacesOptions options;
        private readonly IMemoryCache cache;

        public GooglePlacesClient(HttpClient http, IOptions<GooglePlacesOptions> options, IMemoryCache cache)
        {
            this.http = http;
            this.options = options.Value ?? new GooglePlacesOptions();
            this.cache = cache;
        }

        public string ApiKey => (options.ApiKey ?? "").Trim();

        public bool HasApiKey => ApiKey.Length > 0;

        public TimeSpan CacheTtl
        {
            get
            {
                var hours = options.CacheHours;
                if (hours < 6) hours = 6;
                if (hours > 12) hours = 12;
                return TimeSpan.FromHours(hours);
            }
        }

        public static string WriteReviewUrl(string? placeId, string? overrideLink)
        {
            var custom = (overrideLink ?? "").Trim();
            if (custom.Length > 0) return custom;
            var id = (placeId ?? "").Trim();
            if (id.Length == 0) return "";
            return $"https://search.google.com/local/writereview?placeid={Uri.EscapeDataString(id)}";
        }

        public async Task<GooglePlaceDetailsRes> GetPlaceDetails(string? placeId, bool refresh = false, CancellationToken cancellationToken = default)
        {
            var id = (placeId ?? "").Trim();
            if (!HasApiKey)
            {
                return new GooglePlaceDetailsRes
                {
                    configured = false,
                    setupMessage = MissingKeyMessage,
                    placeId = id,
                };
            }
            if (id.Length == 0)
            {
                return new GooglePlaceDetailsRes
                {
                    configured = false,
                    setupMessage = MissingPlaceMessage,
                };
            }

            var cacheKey = "google-place:" + id;
            if (!refresh && cache.TryGetValue(cacheKey, out GooglePlaceDetailsRes? cached) && cached != null)
            {
                return Clone(cached, cached: true);
            }

            var url = "https://places.googleapis.com/v1/places/" + Uri.EscapeDataString(id);
            using var request = new HttpRequestMessage(HttpMethod.Get, url);
            request.Headers.TryAddWithoutValidation("X-Goog-Api-Key", ApiKey);
            request.Headers.TryAddWithoutValidation("X-Goog-FieldMask", FieldMask);
            request.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));

            using var response = await http.SendAsync(request, cancellationToken);
            var body = await response.Content.ReadAsStringAsync(cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                return new GooglePlaceDetailsRes
                {
                    configured = true,
                    setupMessage = "Google Places could not load this listing. Check the Place ID and API key restrictions.",
                    placeId = id,
                };
            }

            var parsed = ParsePlaceDetails(id, body);
            parsed.syncedAt = DateTime.UtcNow.ToString("o");
            cache.Set(cacheKey, Clone(parsed, cached: false), CacheTtl);
            return parsed;
        }

        public static GooglePlaceDetailsRes ParsePlaceDetails(string placeId, string json)
        {
            var res = new GooglePlaceDetailsRes
            {
                configured = true,
                placeId = placeId,
            };
            if (string.IsNullOrWhiteSpace(json))
                return res;

            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.TryGetProperty("rating", out var rating) && rating.ValueKind == JsonValueKind.Number)
                res.rating = rating.GetDouble();
            if (root.TryGetProperty("userRatingCount", out var count) && count.ValueKind == JsonValueKind.Number)
                res.reviewCount = count.GetInt32();
            if (root.TryGetProperty("googleMapsUri", out var maps) && maps.ValueKind == JsonValueKind.String)
                res.mapsUrl = maps.GetString() ?? "";
            if (string.IsNullOrWhiteSpace(res.mapsUrl) && !string.IsNullOrWhiteSpace(placeId))
                res.mapsUrl = $"https://www.google.com/maps/search/?api=1&query_place_id={Uri.EscapeDataString(placeId)}";

            if (root.TryGetProperty("reviews", out var reviews) && reviews.ValueKind == JsonValueKind.Array)
            {
                foreach (var review in reviews.EnumerateArray())
                {
                    var dto = new GooglePlaceReviewDto();
                    if (review.TryGetProperty("rating", out var r) && r.ValueKind == JsonValueKind.Number)
                        dto.rating = r.GetDouble();
                    dto.relativeTime = ReadString(review, "relativePublishTimeDescription");
                    dto.text = ReadLocalizedText(review, "text");
                    if (string.IsNullOrWhiteSpace(dto.text))
                        dto.text = ReadLocalizedText(review, "originalText");
                    if (review.TryGetProperty("authorAttribution", out var author) && author.ValueKind == JsonValueKind.Object)
                    {
                        dto.author = ReadString(author, "displayName");
                        dto.authorUri = ReadString(author, "uri");
                        dto.photoUri = ReadString(author, "photoUri");
                    }
                    if (string.IsNullOrWhiteSpace(dto.author))
                        dto.author = "Google user";
                    res.reviews.Add(dto);
                }
            }

            if (res.reviewCount <= 0)
                res.reviewCount = res.reviews.Count;
            return res;
        }

        private static string ReadLocalizedText(JsonElement parent, string name)
        {
            if (!parent.TryGetProperty(name, out var node)) return "";
            if (node.ValueKind == JsonValueKind.String) return node.GetString() ?? "";
            if (node.ValueKind == JsonValueKind.Object && node.TryGetProperty("text", out var text) && text.ValueKind == JsonValueKind.String)
                return text.GetString() ?? "";
            return "";
        }

        private static string ReadString(JsonElement parent, string name)
        {
            if (!parent.TryGetProperty(name, out var node) || node.ValueKind != JsonValueKind.String)
                return "";
            return node.GetString() ?? "";
        }

        private static GooglePlaceDetailsRes Clone(GooglePlaceDetailsRes source, bool cached) => new()
        {
            configured = source.configured,
            setupMessage = source.setupMessage,
            placeId = source.placeId,
            rating = source.rating,
            reviewCount = source.reviewCount,
            mapsUrl = source.mapsUrl,
            reviewUrl = source.reviewUrl,
            reviews = source.reviews.Select(r => new GooglePlaceReviewDto
            {
                author = r.author,
                authorUri = r.authorUri,
                photoUri = r.photoUri,
                rating = r.rating,
                text = r.text,
                relativeTime = r.relativeTime,
            }).ToList(),
            syncedAt = source.syncedAt,
            cached = cached,
        };
    }
}
