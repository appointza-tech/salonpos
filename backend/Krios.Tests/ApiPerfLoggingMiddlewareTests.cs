using System.Text;
using System.Text.Json;
using Krios.Middlewares;
using Krios.Utils;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Options;
using Xunit;

namespace Krios.Tests;

public class ApiPerfLoggingMiddlewareTests : IDisposable
{
    private readonly string _tempDir;

    public ApiPerfLoggingMiddlewareTests()
    {
        _tempDir = Path.Combine(Path.GetTempPath(), $"krios-api-perf-{Guid.NewGuid():N}");
        Directory.CreateDirectory(_tempDir);
    }

    public void Dispose()
    {
        if (Directory.Exists(_tempDir))
            Directory.Delete(_tempDir, recursive: true);
    }

    private (ApiPerfLoggingMiddleware middleware, string logPath) CreateMiddleware(
        RequestDelegate next,
        ApiPerfLogOptions? options = null)
    {
        var opts = options ?? new ApiPerfLogOptions
        {
            Enabled = true,
            FilePath = "Logs/api-perf.log",
            MaxBodyChars = 512,
            MaxFullParseBytes = 4096,
        };
        var writer = new ApiPerfLogWriter(opts, _tempDir);
        var middleware = new ApiPerfLoggingMiddleware(next, writer, Options.Create(opts));
        return (middleware, writer.FilePath);
    }

    private static DefaultHttpContext CreateContext(string method, string path, string query = "", string? jsonBody = null)
    {
        var context = new DefaultHttpContext();
        context.Request.Method = method;
        context.Request.Path = path;
        context.Request.QueryString = new QueryString(query);
        context.Response.Body = new MemoryStream();

        if (jsonBody != null)
        {
            var bytes = Encoding.UTF8.GetBytes(jsonBody);
            context.Request.Body = new MemoryStream(bytes);
            context.Request.ContentType = "application/json";
            context.Request.ContentLength = bytes.Length;
        }

        return context;
    }

    [Fact]
    public async Task LogsMultipleApiCallsIntoSingleFileWithTimingAndPayloads()
    {
        var (middleware, logPath) = CreateMiddleware(async ctx =>
        {
            using var reader = new StreamReader(ctx.Request.Body, leaveOpen: true);
            var received = await reader.ReadToEndAsync();
            Assert.NotEmpty(received);

            ctx.SetCurrentUser(new CurrentUser { UserId = 42, OrgId = 7, Role = "Admin" });
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "application/json";
            await ctx.Response.WriteAsync("{\"ok\":true,\"item\":{\"code\":\"SAVE10\"}}");
        });

        var ctx1 = CreateContext("POST", "/api/Coupon/Select", "?page=1", "{\"item\":{\"orgId\":7}}");
        var ctx2 = CreateContext("POST", "/api/Customer/Select", "", "{\"item\":{\"orgId\":7}}");

        await middleware.InvokeAsync(ctx1);
        await middleware.InvokeAsync(ctx2);

        Assert.True(File.Exists(logPath));
        var lines = await File.ReadAllLinesAsync(logPath);
        Assert.Equal(2, lines.Length);

        using var doc1 = JsonDocument.Parse(lines[0]);
        var root1 = doc1.RootElement;
        Assert.Equal("POST", root1.GetProperty("method").GetString());
        Assert.Equal("/api/Coupon/Select?page=1", root1.GetProperty("api").GetString());
        Assert.Equal(200, root1.GetProperty("status").GetInt32());
        Assert.True(root1.GetProperty("ms").GetDouble() >= 0);
        Assert.Equal(42, root1.GetProperty("userId").GetInt64());
        Assert.Equal(7, root1.GetProperty("orgId").GetInt64());
        Assert.Equal("Admin", root1.GetProperty("role").GetString());
        Assert.Equal(7, root1.GetProperty("req").GetProperty("item").GetProperty("orgId").GetInt32());
        Assert.Equal("SAVE10", root1.GetProperty("res").GetProperty("item").GetProperty("code").GetString());

        // Ensure response still reached the caller unmodified.
        ctx1.Response.Body.Position = 0;
        var callerBody = await new StreamReader(ctx1.Response.Body).ReadToEndAsync();
        Assert.Equal("{\"ok\":true,\"item\":{\"code\":\"SAVE10\"}}", callerBody);
    }

    [Fact]
    public async Task RedactsSensitiveFieldsInRequestAndResponse()
    {
        var (middleware, logPath) = CreateMiddleware(async ctx =>
        {
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "application/json";
            await ctx.Response.WriteAsync("{\"token\":\"secret-jwt\",\"item\":{\"email\":\"a@b.com\",\"otp\":\"123456\"}}");
        });

        var ctx = CreateContext(
            "POST",
            "/api/Auth/LoginOrganization",
            "",
            "{\"item\":{\"email\":\"a@b.com\",\"password\":\"hunter2\",\"code\":\"KEEPME\"}}");

        await middleware.InvokeAsync(ctx);

        var line = (await File.ReadAllLinesAsync(logPath)).Single();
        Assert.DoesNotContain("hunter2", line);
        Assert.DoesNotContain("secret-jwt", line);
        Assert.DoesNotContain("123456", line);

        using var doc = JsonDocument.Parse(line);
        Assert.Equal("***", doc.RootElement.GetProperty("req").GetProperty("item").GetProperty("password").GetString());
        Assert.Equal("KEEPME", doc.RootElement.GetProperty("req").GetProperty("item").GetProperty("code").GetString());
        Assert.Equal("***", doc.RootElement.GetProperty("res").GetProperty("token").GetString());
        Assert.Equal("***", doc.RootElement.GetProperty("res").GetProperty("item").GetProperty("otp").GetString());
    }

    [Fact]
    public async Task SkipsNonApiAndOptionsRequests()
    {
        var (middleware, logPath) = CreateMiddleware(async ctx =>
        {
            ctx.Response.StatusCode = 200;
            await ctx.Response.WriteAsync("ok");
        });

        await middleware.InvokeAsync(CreateContext("GET", "/assets/index.js"));
        await middleware.InvokeAsync(CreateContext("GET", "/health"));
        await middleware.InvokeAsync(CreateContext("OPTIONS", "/api/Customer/Select"));

        Assert.False(File.Exists(logPath));
    }

    [Fact]
    public async Task TruncatesLargeJsonBodyAndPreservesCallerRequestStream()
    {
        var large = "{\"item\":{\"content\":\"" + new string('A', 6000) + "\"}}";
        string? seenByController = null;

        var (middleware, logPath) = CreateMiddleware(async ctx =>
        {
            using var reader = new StreamReader(ctx.Request.Body, leaveOpen: true);
            seenByController = await reader.ReadToEndAsync();
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "application/json";
            await ctx.Response.WriteAsync("{\"data\":\"" + new string('B', 6000) + "\"}");
        });

        var ctx = CreateContext("POST", "/api/Asset/Insert", "", large);
        await middleware.InvokeAsync(ctx);

        Assert.Equal(large, seenByController);

        var line = (await File.ReadAllLinesAsync(logPath)).Single();
        using var doc = JsonDocument.Parse(line);
        Assert.Contains("[truncated", doc.RootElement.GetProperty("req").GetString());
        Assert.Contains("[truncated", doc.RootElement.GetProperty("res").GetString());
        Assert.True(doc.RootElement.GetProperty("reqBytes").GetInt64() > 6000);
        Assert.True(doc.RootElement.GetProperty("resBytes").GetInt64() > 6000);
    }

    [Fact]
    public async Task MarksBinaryResponseWithoutDumpingBytes()
    {
        var (middleware, logPath) = CreateMiddleware(async ctx =>
        {
            ctx.Response.StatusCode = 200;
            ctx.Response.ContentType = "image/png";
            await ctx.Response.Body.WriteAsync(new byte[] { 137, 80, 78, 71, 13, 10, 26, 10 });
        });

        await middleware.InvokeAsync(CreateContext("GET", "/api/Asset/File/1"));

        var line = (await File.ReadAllLinesAsync(logPath)).Single();
        using var doc = JsonDocument.Parse(line);
        Assert.Equal("[non-text: image/png, 8 bytes]", doc.RootElement.GetProperty("res").GetString());
        Assert.Equal(8, doc.RootElement.GetProperty("resBytes").GetInt64());
    }

    [Fact]
    public async Task LogsUnhandledExceptionAsStatus500()
    {
        var (middleware, logPath) = CreateMiddleware(_ => throw new InvalidOperationException("boom"));

        await Assert.ThrowsAsync<InvalidOperationException>(
            () => middleware.InvokeAsync(CreateContext("GET", "/api/Crash/Test")));

        var line = (await File.ReadAllLinesAsync(logPath)).Single();
        using var doc = JsonDocument.Parse(line);
        Assert.Equal(500, doc.RootElement.GetProperty("status").GetInt32());
        Assert.Equal("InvalidOperationException: boom", doc.RootElement.GetProperty("error").GetString());
    }
}
