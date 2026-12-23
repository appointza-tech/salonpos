using System.Diagnostics;
using System.Text;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using Krios.Utils;
using Microsoft.Extensions.Options;

namespace Krios.Middlewares
{
    public class ApiPerfLogOptions
    {
        public bool Enabled { get; set; } = true;
        public string FilePath { get; set; } = "Logs/api-perf.log";
        public int MaxBodyChars { get; set; } = 8192;
        public int MaxFullParseBytes { get; set; } = 262144;
    }

    public class ApiPerfLogWriter
    {
        private readonly string _filePath;
        private readonly SemaphoreSlim _lock = new(1, 1);
        private readonly ILogger<ApiPerfLogWriter>? _logger;
        private readonly bool _enabled;
        private static readonly UTF8Encoding Utf8NoBom = new(false);

        public string FilePath => _filePath;

        public ApiPerfLogWriter(
            IOptions<ApiPerfLogOptions> options,
            IWebHostEnvironment env,
            ILogger<ApiPerfLogWriter> logger)
            : this(options.Value, env.ContentRootPath, logger)
        {
        }

        public ApiPerfLogWriter(
            ApiPerfLogOptions options,
            string contentRootPath,
            ILogger<ApiPerfLogWriter>? logger = null)
        {
            _enabled = options.Enabled;
            _logger = logger;

            var configuredPath = string.IsNullOrWhiteSpace(options.FilePath)
                ? "Logs/api-perf.log"
                : options.FilePath.Trim();

            _filePath = Path.IsPathRooted(configuredPath)
                ? configuredPath
                : Path.Combine(contentRootPath, configuredPath);
        }

        public async Task WriteLineAsync(string line)
        {
            if (!_enabled)
                return;

            await _lock.WaitAsync().ConfigureAwait(false);
            try
            {
                var dir = Path.GetDirectoryName(_filePath);
                if (!string.IsNullOrEmpty(dir))
                    Directory.CreateDirectory(dir);

                await using var stream = new FileStream(
                    _filePath,
                    FileMode.Append,
                    FileAccess.Write,
                    FileShare.ReadWrite,
                    bufferSize: 4096,
                    useAsync: true);
                var bytes = Utf8NoBom.GetBytes(line + Environment.NewLine);
                await stream.WriteAsync(bytes).ConfigureAwait(false);
                await stream.FlushAsync().ConfigureAwait(false);
            }
            catch (Exception ex)
            {
                _logger?.LogWarning(ex, "Failed to write API performance log entry to {FilePath}", _filePath);
            }
            finally
            {
                _lock.Release();
            }
        }
    }

    public class ApiPerfLoggingMiddleware
    {
        private static readonly HashSet<string> SensitiveKeys = new(StringComparer.OrdinalIgnoreCase)
        {
            "password",
            "passwordhash",
            "currentpassword",
            "newpassword",
            "oldpassword",
            "confirmpassword",
            "token",
            "accesstoken",
            "refreshtoken",
            "idtoken",
            "jwt",
            "authorization",
            "otp",
            "otpcode",
            "secret",
            "clientsecret",
            "apikey",
            "cardnumber",
            "cvv",
            "pin",
            "smtppassword",
        };

        private static readonly Regex SensitiveJsonRegex = new(
            @"""(?<key>password|passwordhash|currentpassword|newpassword|oldpassword|confirmpassword|token|accesstoken|refreshtoken|idtoken|jwt|authorization|otp|otpcode|secret|clientsecret|apikey|cardnumber|cvv|pin|smtppassword)""\s*:\s*""(?:\\.|[^""\\])*""",
            RegexOptions.IgnoreCase | RegexOptions.Compiled);

        private static readonly JsonSerializerOptions LogJsonOptions = new()
        {
            WriteIndented = false,
            Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        };

        private readonly RequestDelegate _next;
        private readonly ApiPerfLogWriter _writer;
        private readonly ApiPerfLogOptions _options;

        public ApiPerfLoggingMiddleware(
            RequestDelegate next,
            ApiPerfLogWriter writer,
            IOptions<ApiPerfLogOptions> options)
        {
            _next = next;
            _writer = writer;
            _options = options.Value;
        }

        public async Task InvokeAsync(HttpContext context)
        {
            if (!_options.Enabled || !ShouldLog(context.Request))
            {
                await _next(context);
                return;
            }

            var startTimestamp = Stopwatch.GetTimestamp();
            var maxBodyChars = Math.Max(256, _options.MaxBodyChars);
            var maxFullParseBytes = Math.Max(maxBodyChars, _options.MaxFullParseBytes);

            var (reqPayload, reqBytes) = await CaptureRequestBodyAsync(context.Request, maxBodyChars, maxFullParseBytes);

            var originalBody = context.Response.Body;
            await using var captureStream = new ResponseCaptureStream(
                originalBody,
                () => IsTextContentType(context.Response.ContentType),
                maxFullParseBytes);
            context.Response.Body = captureStream;

            Exception? unhandled = null;
            try
            {
                await _next(context);
            }
            catch (Exception ex)
            {
                unhandled = ex;
                throw;
            }
            finally
            {
                context.Response.Body = originalBody;
                var elapsedMs = Math.Round(Stopwatch.GetElapsedTime(startTimestamp).TotalMilliseconds, 2);

                var resBytes = captureStream.TotalBytesWritten > 0
                    ? captureStream.TotalBytesWritten
                    : (context.Response.ContentLength ?? 0);

                var resPayload = FormatResponseBody(
                    captureStream,
                    context.Response.ContentType,
                    resBytes,
                    maxBodyChars);

                var user = context.GetCurrentUser();
                var entry = new Dictionary<string, object?>
                {
                    ["ts"] = DateTimeOffset.Now.ToString("O"),
                    ["traceId"] = context.TraceIdentifier,
                    ["method"] = context.Request.Method,
                    ["api"] = context.Request.Path.Value + context.Request.QueryString.Value,
                    ["status"] = unhandled != null && context.Response.StatusCode < 400
                        ? StatusCodes.Status500InternalServerError
                        : context.Response.StatusCode,
                    ["ms"] = elapsedMs,
                    ["userId"] = user.IsAuthenticated ? user.UserId : null,
                    ["orgId"] = user.OrgId > 0 ? user.OrgId : null,
                    ["role"] = user.IsAuthenticated && !string.IsNullOrEmpty(user.Role) ? user.Role : null,
                    ["reqBytes"] = reqBytes,
                    ["resBytes"] = resBytes,
                    ["req"] = reqPayload,
                    ["res"] = resPayload,
                };

                if (unhandled != null)
                    entry["error"] = $"{unhandled.GetType().Name}: {unhandled.Message}";

                var line = JsonSerializer.Serialize(entry, LogJsonOptions);
                await _writer.WriteLineAsync(line);
            }
        }

        private static bool ShouldLog(HttpRequest request)
        {
            if (HttpMethods.IsOptions(request.Method))
                return false;

            var path = request.Path.Value;
            return !string.IsNullOrEmpty(path) && path.StartsWith("/api/", StringComparison.OrdinalIgnoreCase);
        }

        private static bool IsTextContentType(string? contentType)
        {
            if (string.IsNullOrWhiteSpace(contentType))
                return false;

            return contentType.StartsWith("application/json", StringComparison.OrdinalIgnoreCase)
                || contentType.StartsWith("application/problem+json", StringComparison.OrdinalIgnoreCase)
                || contentType.StartsWith("application/x-www-form-urlencoded", StringComparison.OrdinalIgnoreCase)
                || contentType.StartsWith("application/xml", StringComparison.OrdinalIgnoreCase)
                || contentType.StartsWith("text/", StringComparison.OrdinalIgnoreCase)
                || contentType.Contains("+json", StringComparison.OrdinalIgnoreCase)
                || contentType.Contains("+xml", StringComparison.OrdinalIgnoreCase);
        }

        private static async Task<(object? payload, long bytes)> CaptureRequestBodyAsync(
            HttpRequest request,
            int maxBodyChars,
            int maxFullParseBytes)
        {
            var contentLength = request.ContentLength;
            if (contentLength == 0)
                return (null, 0);

            if (!string.IsNullOrWhiteSpace(request.ContentType) && !IsTextContentType(request.ContentType))
            {
                return ($"[non-text: {request.ContentType}, {contentLength?.ToString() ?? "unknown"} bytes]", contentLength ?? 0);
            }

            if (contentLength == null && string.IsNullOrWhiteSpace(request.ContentType))
                return (null, 0);

            request.EnableBuffering();
            try
            {
                if (contentLength.HasValue && contentLength.Value > maxFullParseBytes)
                {
                    var prefix = await ReadPrefixUtf8Async(request.Body, maxBodyChars);
                    var redacted = RedactRaw(prefix);
                    return ($"{redacted}...[truncated, {contentLength.Value} bytes total]", contentLength.Value);
                }

                var buffer = await ReadUpToBytesAsync(request.Body, maxFullParseBytes + 1);
                var truncated = buffer.Length > maxFullParseBytes;
                var byteCount = truncated ? (contentLength ?? buffer.Length) : buffer.Length;
                if (byteCount == 0)
                    return (null, 0);

                var text = Encoding.UTF8.GetString(buffer, 0, Math.Min(buffer.Length, maxFullParseBytes));
                if (truncated)
                    return (TruncateAndRedact(text, maxBodyChars, byteCount), byteCount);

                return (SanitizePayload(text, request.ContentType, maxBodyChars, byteCount), byteCount);
            }
            finally
            {
                if (request.Body.CanSeek)
                    request.Body.Position = 0;
            }
        }

        private static object? FormatResponseBody(
            ResponseCaptureStream capture,
            string? contentType,
            long totalBytes,
            int maxBodyChars)
        {
            if (totalBytes == 0)
                return null;

            if (capture.SkippedBinary)
                return $"[non-text: {contentType ?? "binary"}, {totalBytes} bytes]";

            var captured = capture.GetCapturedBytes();
            if (captured.Length == 0)
            {
                if (!string.IsNullOrWhiteSpace(contentType) && !IsTextContentType(contentType))
                    return $"[non-text: {contentType}, {totalBytes} bytes]";
                return null;
            }

            var text = Encoding.UTF8.GetString(captured);
            if (capture.WasTruncated)
                return TruncateAndRedact(text, maxBodyChars, totalBytes);

            return SanitizePayload(text, contentType, maxBodyChars, totalBytes);
        }

        private static object? SanitizePayload(string raw, string? contentType, int maxBodyChars, long totalBytes)
        {
            if (string.IsNullOrWhiteSpace(raw))
                return null;

            var looksJson = (!string.IsNullOrWhiteSpace(contentType) &&
                (contentType.Contains("json", StringComparison.OrdinalIgnoreCase)))
                || raw.TrimStart().StartsWith('{')
                || raw.TrimStart().StartsWith('[');

            if (looksJson)
            {
                try
                {
                    var node = JsonNode.Parse(raw);
                    if (node != null)
                    {
                        RedactJsonNode(node);
                        var serialized = node.ToJsonString(LogJsonOptions);
                        if (serialized.Length <= maxBodyChars)
                            return node;

                        return $"{serialized[..maxBodyChars]}...[truncated, {totalBytes} bytes total]";
                    }
                }
                catch (JsonException)
                {
                    // Fall back to raw text sanitization.
                }
            }

            return TruncateAndRedact(raw, maxBodyChars, totalBytes);
        }

        private static string TruncateAndRedact(string raw, int maxBodyChars, long totalBytes)
        {
            var redacted = RedactRaw(raw);
            if (redacted.Length <= maxBodyChars)
                return redacted;

            return $"{redacted[..maxBodyChars]}...[truncated, {totalBytes} bytes total]";
        }

        private static string RedactRaw(string raw)
        {
            return SensitiveJsonRegex.Replace(raw, m => $"\"{m.Groups["key"].Value}\":\"***\"");
        }

        private static void RedactJsonNode(JsonNode node)
        {
            if (node is JsonObject obj)
            {
                foreach (var key in obj.Select(kvp => kvp.Key).ToList())
                {
                    if (SensitiveKeys.Contains(key))
                    {
                        obj[key] = "***";
                    }
                    else if (obj[key] != null)
                    {
                        RedactJsonNode(obj[key]!);
                    }
                }
            }
            else if (node is JsonArray arr)
            {
                foreach (var item in arr)
                {
                    if (item != null)
                        RedactJsonNode(item);
                }
            }
        }

        private static async Task<byte[]> ReadUpToBytesAsync(Stream stream, int maxBytes)
        {
            using var ms = new MemoryStream(Math.Min(maxBytes, 4096));
            var buffer = new byte[Math.Min(maxBytes, 8192)];
            int remaining = maxBytes;
            while (remaining > 0)
            {
                var read = await stream.ReadAsync(buffer.AsMemory(0, Math.Min(buffer.Length, remaining)));
                if (read == 0)
                    break;
                ms.Write(buffer, 0, read);
                remaining -= read;
            }
            return ms.ToArray();
        }

        private static async Task<string> ReadPrefixUtf8Async(Stream stream, int maxBytes)
        {
            var bytes = await ReadUpToBytesAsync(stream, maxBytes);
            return Encoding.UTF8.GetString(bytes);
        }

        private sealed class ResponseCaptureStream : Stream
        {
            private readonly Stream _inner;
            private readonly Func<bool> _shouldCapture;
            private readonly int _maxCaptureBytes;
            private MemoryStream? _capture;
            private bool? _capturing;

            public long TotalBytesWritten { get; private set; }
            public bool WasTruncated { get; private set; }
            public bool SkippedBinary { get; private set; }

            public ResponseCaptureStream(Stream inner, Func<bool> shouldCapture, int maxCaptureBytes)
            {
                _inner = inner;
                _shouldCapture = shouldCapture;
                _maxCaptureBytes = maxCaptureBytes;
            }

            public byte[] GetCapturedBytes() => _capture?.ToArray() ?? Array.Empty<byte>();

            public override bool CanRead => _inner.CanRead;
            public override bool CanSeek => _inner.CanSeek;
            public override bool CanWrite => _inner.CanWrite;
            public override long Length => _inner.Length;

            public override long Position
            {
                get => _inner.Position;
                set => _inner.Position = value;
            }

            public override void Flush() => _inner.Flush();
            public override Task FlushAsync(CancellationToken cancellationToken) => _inner.FlushAsync(cancellationToken);
            public override int Read(byte[] buffer, int offset, int count) => _inner.Read(buffer, offset, count);
            public override long Seek(long offset, SeekOrigin origin) => _inner.Seek(offset, origin);
            public override void SetLength(long value) => _inner.SetLength(value);

            public override void Write(byte[] buffer, int offset, int count)
            {
                CaptureBytes(buffer.AsSpan(offset, count));
                _inner.Write(buffer, offset, count);
            }

            public override void Write(ReadOnlySpan<byte> buffer)
            {
                CaptureBytes(buffer);
                _inner.Write(buffer);
            }

            public override Task WriteAsync(byte[] buffer, int offset, int count, CancellationToken cancellationToken)
            {
                CaptureBytes(buffer.AsSpan(offset, count));
                return _inner.WriteAsync(buffer, offset, count, cancellationToken);
            }

            public override ValueTask WriteAsync(ReadOnlyMemory<byte> buffer, CancellationToken cancellationToken = default)
            {
                CaptureBytes(buffer.Span);
                return _inner.WriteAsync(buffer, cancellationToken);
            }

            private void CaptureBytes(ReadOnlySpan<byte> buffer)
            {
                if (buffer.Length == 0)
                    return;

                TotalBytesWritten += buffer.Length;

                if (_capturing == null)
                {
                    _capturing = _shouldCapture();
                    if (!_capturing.Value)
                    {
                        SkippedBinary = true;
                        return;
                    }
                    _capture = new MemoryStream(Math.Min(buffer.Length, 4096));
                }

                if (!_capturing.Value || _capture == null)
                    return;

                var remaining = _maxCaptureBytes - (int)_capture.Length;
                if (remaining <= 0)
                {
                    WasTruncated = true;
                    return;
                }

                var toCopy = Math.Min(remaining, buffer.Length);
                _capture.Write(buffer[..toCopy]);
                if (toCopy < buffer.Length)
                    WasTruncated = true;
            }
        }
    }
}
