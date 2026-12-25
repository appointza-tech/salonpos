using System.Net;
using System.Net.Sockets;

namespace Krios.Utils
{
    public sealed class LoginClientSnapshot
    {
        public string IpAddress { get; init; } = "";
        public string UserAgent { get; init; } = "";
        public string Device { get; init; } = "";
        public string AcceptLanguage { get; init; } = "";
        public string HeaderCountry { get; init; } = "";
    }

    /// <summary>Request metadata stored on login history. Pure helpers so they can be unit-tested.</summary>
    public static class LoginClientInfo
    {
        public static LoginClientSnapshot FromHttp(HttpContext? context)
        {
            if (context == null)
            {
                return new LoginClientSnapshot { IpAddress = "unknown", Device = "Unknown" };
            }

            var ip = NormalizeIp(context.Connection.RemoteIpAddress);
            var ua = Truncate(context.Request.Headers.UserAgent.ToString(), 400);
            var lang = Truncate(context.Request.Headers.AcceptLanguage.ToString(), 80);
            var country = FirstHeader(context, "CF-IPCountry", "CloudFront-Viewer-Country", "X-Appengine-Country");
            return new LoginClientSnapshot
            {
                IpAddress = string.IsNullOrWhiteSpace(ip) ? "unknown" : ip,
                UserAgent = ua,
                Device = DeviceSummary(ua),
                AcceptLanguage = lang,
                HeaderCountry = country,
            };
        }

        public static string NormalizeIp(IPAddress? address)
        {
            if (address == null) return "";
            if (address.IsIPv4MappedToIPv6)
                address = address.MapToIPv4();
            return address.ToString();
        }

        public static bool IsPrivateOrLocal(string? ip)
        {
            if (string.IsNullOrWhiteSpace(ip) || ip == "unknown") return true;
            if (!IPAddress.TryParse(ip, out var address)) return true;
            if (address.IsIPv4MappedToIPv6)
                address = address.MapToIPv4();
            if (IPAddress.IsLoopback(address)) return true;
            if (address.AddressFamily == AddressFamily.InterNetwork)
            {
                var bytes = address.GetAddressBytes();
                if (bytes[0] == 10) return true;
                if (bytes[0] == 127) return true;
                if (bytes[0] == 192 && bytes[1] == 168) return true;
                if (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) return true;
                if (bytes[0] == 169 && bytes[1] == 254) return true;
            }
            if (address.AddressFamily == AddressFamily.InterNetworkV6)
            {
                if (address.IsIPv6LinkLocal || address.IsIPv6SiteLocal || address.IsIPv6UniqueLocal)
                    return true;
            }
            return false;
        }

        public static string DeviceSummary(string? userAgent)
        {
            var ua = (userAgent ?? "").Trim();
            if (ua.Length == 0) return "Unknown";
            var mobile = ContainsAny(ua, "Mobile", "Android", "iPhone", "iPad");
            var browser =
                ContainsAny(ua, "Edg/") ? "Edge" :
                ContainsAny(ua, "Chrome/") && !ContainsAny(ua, "Edg/") ? "Chrome" :
                ContainsAny(ua, "Firefox/") ? "Firefox" :
                ContainsAny(ua, "Safari/") && !ContainsAny(ua, "Chrome/") ? "Safari" :
                "Browser";
            var os =
                ContainsAny(ua, "Android") ? "Android" :
                ContainsAny(ua, "iPhone", "iPad") ? "iOS" :
                ContainsAny(ua, "Windows") ? "Windows" :
                ContainsAny(ua, "Mac OS", "Macintosh") ? "macOS" :
                ContainsAny(ua, "Linux") ? "Linux" :
                "";
            var kind = mobile ? "Mobile" : "Desktop";
            return string.IsNullOrWhiteSpace(os) ? $"{kind} · {browser}" : $"{kind} · {browser} · {os}";
        }

        public static string FormatLocation(string? city, string? region, string? country)
        {
            var parts = new[] { city, region, country }
                .Select(p => (p ?? "").Trim())
                .Where(p => p.Length > 0)
                .Distinct(StringComparer.OrdinalIgnoreCase);
            var label = string.Join(", ", parts);
            return label.Length > 0 ? label : "Unknown";
        }

        public static bool CanViewOrgHistory(string? role)
        {
            var raw = (role ?? "").Trim();
            if (raw.Length == 0) return false;
            return raw.Equals("Owner", StringComparison.OrdinalIgnoreCase)
                || raw.Equals("Admin", StringComparison.OrdinalIgnoreCase)
                || raw.Equals("ADMIN", StringComparison.OrdinalIgnoreCase)
                || Services.Krios.ScreenAccess.IsSuperAdminRole(raw);
        }

        private static string FirstHeader(HttpContext context, params string[] names)
        {
            foreach (var name in names)
            {
                var value = context.Request.Headers[name].ToString().Trim();
                if (value.Length > 0 && !value.Equals("XX", StringComparison.OrdinalIgnoreCase))
                    return Truncate(value, 8).ToUpperInvariant();
            }
            return "";
        }

        private static bool ContainsAny(string value, params string[] needles) =>
            needles.Any(n => value.Contains(n, StringComparison.OrdinalIgnoreCase));

        private static string Truncate(string value, int max) =>
            value.Length <= max ? value : value[..max];
    }
}
