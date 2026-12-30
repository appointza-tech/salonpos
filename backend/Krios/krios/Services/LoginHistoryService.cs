using System.Data.Common;
using System.Text.Json;
using Krios.Models.Krios;
using Krios.Utils;

namespace Krios.Services.Krios
{
    public class LoginHistoryService
    {
        private static readonly HttpClient GeoClient = new() { Timeout = TimeSpan.FromSeconds(2) };
        private static bool tableReady;

        private readonly IDbProvider dbprovider;
        private readonly IHttpContextAccessor httpContextAccessor;
        private readonly UserService userService;

        public LoginHistoryService(
            IDbProvider dbprovider,
            IHttpContextAccessor httpContextAccessor,
            UserService userService)
        {
            this.dbprovider = dbprovider;
            this.httpContextAccessor = httpContextAccessor;
            this.userService = userService;
        }

        public async Task RecordAsync(LoginHistoryWrite write)
        {
            try
            {
                var client = LoginClientInfo.FromHttp(httpContextAccessor.HttpContext);
                var geo = await LookupLocation(client);
                using IDb db = await dbprovider.GetDb();
                await db.Connect();
                await EnsureTable(db);
                var cmd = db.GetCommand(@"
                    INSERT INTO ""loginHistory"" (
                        ""orgId"", ""locationId"", ""userId"", ""userName"", identifier, role, outlet,
                        ""eventName"", success, reason, ""ipAddress"", ""userAgent"", device, ""acceptLanguage"",
                        city, region, country, location, createdon
                    ) VALUES (
                        @orgId, @locationId, @userId, @userName, @identifier, @role, @outlet,
                        @eventName, @success, @reason, @ipAddress, @userAgent, @device, @acceptLanguage,
                        @city, @region, @country, @location, @createdon
                    );
                ");
                db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = write.orgId;
                db.AddParameter(cmd, "locationId", DbTypes.Types.Long).Value = write.locationId;
                db.AddParameter(cmd, "userId", DbTypes.Types.Long).Value = write.userId;
                db.AddParameter(cmd, "userName", DbTypes.Types.String).Value = write.userName ?? "";
                db.AddParameter(cmd, "identifier", DbTypes.Types.String).Value = Truncate(write.identifier, 120);
                db.AddParameter(cmd, "role", DbTypes.Types.String).Value = write.role ?? "";
                db.AddParameter(cmd, "outlet", DbTypes.Types.String).Value = write.outlet ?? "";
                db.AddParameter(cmd, "eventName", DbTypes.Types.String).Value = string.IsNullOrWhiteSpace(write.eventName) ? "Login" : write.eventName;
                db.AddParameter(cmd, "success", DbTypes.Types.Boolean).Value = write.success;
                db.AddParameter(cmd, "reason", DbTypes.Types.String).Value = Truncate(write.reason, 80);
                db.AddParameter(cmd, "ipAddress", DbTypes.Types.String).Value = client.IpAddress;
                db.AddParameter(cmd, "userAgent", DbTypes.Types.String).Value = client.UserAgent;
                db.AddParameter(cmd, "device", DbTypes.Types.String).Value = client.Device;
                db.AddParameter(cmd, "acceptLanguage", DbTypes.Types.String).Value = client.AcceptLanguage;
                db.AddParameter(cmd, "city", DbTypes.Types.String).Value = geo.city;
                db.AddParameter(cmd, "region", DbTypes.Types.String).Value = geo.region;
                db.AddParameter(cmd, "country", DbTypes.Types.String).Value = geo.country;
                db.AddParameter(cmd, "location", DbTypes.Types.String).Value = geo.location;
                db.AddParameter(cmd, "createdon", DbTypes.Types.DateTime).Value = DateTime.UtcNow;
                await db.ExecuteNonQuery(cmd);
            }
            catch
            {
                // Login must succeed even if history cannot be written.
            }
        }

        public async Task<List<LoginHistory>> Select(LoginHistorySelectReq req)
        {
            var current = httpContextAccessor.HttpContext.GetCurrentUser();
            if (!current.IsAuthenticated)
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "Sign in to view login history.");

            var account = await LoadAccount(current);
            var role = account?.role ?? current.Role;
            var canSeeOrg = current.IsSuperAdmin || LoginClientInfo.CanViewOrgHistory(role);

            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await EnsureTable(db);

            var sql = @"
                SELECT id, ""orgId"", ""locationId"", ""userId"", ""userName"", identifier, role, outlet,
                       ""eventName"", success, reason, ""ipAddress"", ""userAgent"", device, ""acceptLanguage"",
                       city, region, country, location, createdon
                FROM ""loginHistory""
                WHERE 1 = 1
            ";
            if (req.id > 0)
                sql += @" AND id = @id";
            if (!canSeeOrg)
                sql += @" AND ""userId"" = @selfId";
            else if (!current.IsSuperAdmin && current.OrgId > 0)
                sql += @" AND ""orgId"" = @orgId";
            else if (current.IsSuperAdmin && req.orgId > 0)
                sql += @" AND ""orgId"" = @orgId";
            if (canSeeOrg && req.userId > 0)
                sql += @" AND ""userId"" = @userId";
            if (string.Equals(req.success, "Yes", StringComparison.OrdinalIgnoreCase))
                sql += " AND success = TRUE";
            if (string.Equals(req.success, "No", StringComparison.OrdinalIgnoreCase))
                sql += " AND success = FALSE";
            sql += " ORDER BY id DESC LIMIT 200;";

            var cmd = db.GetCommand(sql);
            if (req.id > 0)
                db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = req.id;
            if (!canSeeOrg)
                db.AddParameter(cmd, "selfId", DbTypes.Types.Long).Value = current.UserId;
            else if (!current.IsSuperAdmin && current.OrgId > 0)
                db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = current.OrgId;
            else if (current.IsSuperAdmin && req.orgId > 0)
                db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = req.orgId;
            if (canSeeOrg && req.userId > 0)
                db.AddParameter(cmd, "userId", DbTypes.Types.Long).Value = req.userId;

            var rows = new List<LoginHistory>();
            using var reader = await db.Execute(cmd);
            while (await reader.ReadAsync())
                rows.Add(Map(reader));
            return rows;
        }

        private async Task<User?> LoadAccount(CurrentUser current)
        {
            var users = await userService.Select(new UserSelectReq { id = current.UserId, orgId = current.OrgId });
            var account = users.FirstOrDefault();
            if (account == null && current.UserId > 0)
            {
                users = await userService.Select(new UserSelectReq { id = current.UserId });
                account = users.FirstOrDefault();
            }
            return account;
        }

        private static async Task<(string city, string region, string country, string location)> LookupLocation(LoginClientSnapshot client)
        {
            if (LoginClientInfo.IsPrivateOrLocal(client.IpAddress))
            {
                var local = string.IsNullOrWhiteSpace(client.HeaderCountry)
                    ? "Local network"
                    : LoginClientInfo.FormatLocation("", "", client.HeaderCountry);
                return ("", "", client.HeaderCountry, local);
            }

            try
            {
                using var response = await GeoClient.GetAsync($"https://ipwho.is/{Uri.EscapeDataString(client.IpAddress)}");
                if (response.IsSuccessStatusCode)
                {
                    await using var stream = await response.Content.ReadAsStreamAsync();
                    using var doc = await JsonDocument.ParseAsync(stream);
                    var root = doc.RootElement;
                    if (!root.TryGetProperty("success", out var ok) || ok.ValueKind != JsonValueKind.False)
                    {
                        var city = ReadJson(root, "city");
                        var region = ReadJson(root, "region");
                        var country = ReadJson(root, "country");
                        if (string.IsNullOrWhiteSpace(country))
                            country = client.HeaderCountry;
                        return (city, region, country, LoginClientInfo.FormatLocation(city, region, country));
                    }
                }
            }
            catch
            {
                // Geo lookup is best-effort.
            }

            var fallbackCountry = client.HeaderCountry;
            return ("", "", fallbackCountry, LoginClientInfo.FormatLocation("", "", fallbackCountry));
        }

        private static string ReadJson(JsonElement root, string name) =>
            root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
                ? value.GetString()?.Trim() ?? ""
                : "";

        private static async Task EnsureTable(IDb db)
        {
            if (tableReady) return;
            var cmd = db.GetCommand(@"
                CREATE TABLE IF NOT EXISTS ""loginHistory"" (
                    id BIGSERIAL PRIMARY KEY,
                    ""orgId"" BIGINT NOT NULL DEFAULT 0,
                    ""locationId"" BIGINT NOT NULL DEFAULT 0,
                    ""userId"" BIGINT NOT NULL DEFAULT 0,
                    ""userName"" VARCHAR(255) DEFAULT '',
                    identifier VARCHAR(255) DEFAULT '',
                    role VARCHAR(64) DEFAULT '',
                    outlet VARCHAR(255) DEFAULT '',
                    ""eventName"" VARCHAR(32) NOT NULL DEFAULT 'Login',
                    success BOOLEAN NOT NULL DEFAULT FALSE,
                    reason VARCHAR(128) DEFAULT '',
                    ""ipAddress"" VARCHAR(64) DEFAULT '',
                    ""userAgent"" TEXT DEFAULT '',
                    device VARCHAR(128) DEFAULT '',
                    ""acceptLanguage"" VARCHAR(128) DEFAULT '',
                    city VARCHAR(128) DEFAULT '',
                    region VARCHAR(128) DEFAULT '',
                    country VARCHAR(128) DEFAULT '',
                    location VARCHAR(255) DEFAULT '',
                    createdon TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE INDEX IF NOT EXISTS idx_login_history_org ON ""loginHistory"" (""orgId"", createdon DESC);
                CREATE INDEX IF NOT EXISTS idx_login_history_user ON ""loginHistory"" (""userId"", createdon DESC);
            ");
            await db.ExecuteNonQuery(cmd);
            tableReady = true;
        }

        private static LoginHistory Map(DbDataReader reader)
        {
            return new LoginHistory
            {
                id = ReadLong(reader, "id"),
                orgId = ReadLong(reader, "orgId"),
                locationId = ReadLong(reader, "locationId"),
                userId = ReadLong(reader, "userId"),
                userName = reader["userName"]?.ToString() ?? "",
                identifier = reader["identifier"]?.ToString() ?? "",
                role = reader["role"]?.ToString() ?? "",
                outlet = reader["outlet"]?.ToString() ?? "",
                eventName = reader["eventName"]?.ToString() ?? "",
                success = reader["success"] != DBNull.Value && Convert.ToBoolean(reader["success"]),
                reason = reader["reason"]?.ToString() ?? "",
                ipAddress = reader["ipAddress"]?.ToString() ?? "",
                userAgent = reader["userAgent"]?.ToString() ?? "",
                device = reader["device"]?.ToString() ?? "",
                acceptLanguage = reader["acceptLanguage"]?.ToString() ?? "",
                city = reader["city"]?.ToString() ?? "",
                region = reader["region"]?.ToString() ?? "",
                country = reader["country"]?.ToString() ?? "",
                location = reader["location"]?.ToString() ?? "",
                createdon = reader["createdon"] == DBNull.Value ? DateTime.UtcNow : Convert.ToDateTime(reader["createdon"]),
            };
        }

        private static long ReadLong(DbDataReader reader, string column)
        {
            var value = reader[column];
            return value == DBNull.Value ? 0 : Convert.ToInt64(value);
        }

        private static string Truncate(string? value, int max)
        {
            var text = (value ?? "").Trim();
            return text.Length <= max ? text : text[..max];
        }
    }
}
