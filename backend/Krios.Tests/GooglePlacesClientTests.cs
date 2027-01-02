using System.Net;
using System.Text;
using Krios.Services.Krios;
using Krios.Utils;
using Microsoft.Extensions.Caching.Memory;
using Microsoft.Extensions.Options;
using Xunit;

namespace Krios.Tests;

public class GooglePlacesClientTests
{
    [Fact]
    public async Task MissingKey_ReturnsSetupMessageWithoutCallingGoogle()
    {
        var handler = new StubHandler(_ => throw new InvalidOperationException("should not call Google"));
        var client = CreateClient(handler, apiKey: "");
        var result = await client.GetPlaceDetails("ChIJabc");
        Assert.False(result.configured);
        Assert.Contains("GooglePlaces:ApiKey", result.setupMessage);
        Assert.Equal(0, handler.Calls);
    }

    [Fact]
    public async Task MissingPlaceId_ReturnsSetupMessageWithoutCallingGoogle()
    {
        var handler = new StubHandler(_ => throw new InvalidOperationException("should not call Google"));
        var client = CreateClient(handler, apiKey: "test-key");
        var result = await client.GetPlaceDetails("  ");
        Assert.False(result.configured);
        Assert.Contains("Place ID", result.setupMessage);
        Assert.Equal(0, handler.Calls);
    }

    [Fact]
    public async Task PlaceDetails_SendsApiKeyHeaderAndParsesReviews()
    {
        HttpRequestMessage? seen = null;
        var handler = new StubHandler(req =>
        {
            seen = req;
            return Json(@"{
              ""rating"": 4.6,
              ""userRatingCount"": 128,
              ""googleMapsUri"": ""https://maps.google.com/?cid=1"",
              ""reviews"": [
                {
                  ""rating"": 5,
                  ""relativePublishTimeDescription"": ""2 weeks ago"",
                  ""text"": { ""text"": ""Great cut"" },
                  ""authorAttribution"": {
                    ""displayName"": ""Asha"",
                    ""uri"": ""https://www.google.com/maps/contrib/1"",
                    ""photoUri"": ""https://lh3.googleusercontent.com/a/photo""
                  }
                }
              ]
            }");
        });
        var client = CreateClient(handler, apiKey: "server-secret");
        var result = await client.GetPlaceDetails("ChIJabc");

        Assert.True(result.configured);
        Assert.Equal(4.6, result.rating);
        Assert.Equal(128, result.reviewCount);
        Assert.Equal("https://maps.google.com/?cid=1", result.mapsUrl);
        Assert.Single(result.reviews);
        Assert.Equal("Asha", result.reviews[0].author);
        Assert.Equal("Great cut", result.reviews[0].text);
        Assert.Equal("2 weeks ago", result.reviews[0].relativeTime);
        Assert.Equal("https://www.google.com/maps/contrib/1", result.reviews[0].authorUri);
        Assert.NotNull(seen);
        Assert.Equal("server-secret", seen!.Headers.GetValues("X-Goog-Api-Key").Single());
        Assert.Equal(GooglePlacesClient.FieldMask, seen.Headers.GetValues("X-Goog-FieldMask").Single());
        Assert.Contains("/v1/places/ChIJabc", seen.RequestUri!.ToString());
        Assert.DoesNotContain("server-secret", seen.RequestUri!.ToString());
    }

    [Fact]
    public async Task PlaceDetails_CachesTheSecondCall()
    {
        var handler = new StubHandler(_ => Json(@"{ ""rating"": 4.1, ""userRatingCount"": 9, ""reviews"": [] }"));
        var client = CreateClient(handler, apiKey: "k");
        var first = await client.GetPlaceDetails("ChIJ99");
        var second = await client.GetPlaceDetails("ChIJ99");
        Assert.Equal(1, handler.Calls);
        Assert.False(first.cached);
        Assert.True(second.cached);
        Assert.Equal(4.1, second.rating);
    }

    private static GooglePlacesClient CreateClient(StubHandler handler, string apiKey)
    {
        var http = new HttpClient(handler);
        var options = Options.Create(new GooglePlacesOptions { ApiKey = apiKey, CacheHours = 8 });
        return new GooglePlacesClient(http, options, new MemoryCache(new MemoryCacheOptions()));
    }

    private static HttpResponseMessage Json(string body) => new(HttpStatusCode.OK)
    {
        Content = new StringContent(body, Encoding.UTF8, "application/json"),
    };

    private sealed class StubHandler : HttpMessageHandler
    {
        private readonly Func<HttpRequestMessage, HttpResponseMessage> respond;
        public int Calls { get; private set; }

        public StubHandler(Func<HttpRequestMessage, HttpResponseMessage> respond)
        {
            this.respond = respond;
        }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Calls++;
            return Task.FromResult(respond(request));
        }
    }
}
