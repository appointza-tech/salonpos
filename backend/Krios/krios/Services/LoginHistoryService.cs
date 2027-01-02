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

            User? account = null;
            try
            {
                account = await LoadAccount(current);
            }
            catch
            {
                // Fall back to the JWT role if the user row cannot be loaded.
            }
            var role = account?.role ?? current.Role;
            var canSeeOrg = current.IsSuperAdmin || LoginClientInfo.CanViewOrgHistory(role);

            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await EnsureTable(db);
            if (!await TableExists(db))
                return new List<LoginHistory>();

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
            try
            {
                using var reader = await db.Execute(cmd);
                while (await reader.ReadAsync())
                    rows.Add(Map(reader));
            }
            catch
            {
                tableReady = false;
                await EnsureTable(db);
                using var reader = await db.Execute(cmd);
                while (await reader.ReadAsync())
                    rows.Add(Map(reader));
            }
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
            var exists = await TableExists(db);
            if (!exists)
            {
                try
                {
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
                );");
                    await db.ExecuteNonQuery(cmd);
                }
                catch
                {
                    exists = await TableExists(db);
                    if (!exists) throw;
                }
                exists = await TableExists(db);
            }

            if (exists)
            {
                await TryAddMissingColumns(db);
                await TryCreateIndex(db, @"CREATE INDEX IF NOT EXISTS idx_login_history_org ON ""loginHistory"" (""orgId"", createdon DESC);");
                await TryCreateIndex(db, @"CREATE INDEX IF NOT EXISTS idx_login_history_user ON ""loginHistory"" (""userId"", createdon DESC);");
                tableReady = true;
            }
        }

        private static async Task<bool> TableExists(IDb db)
        {
            var cmd = db.GetCommand(@"
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = ANY (current_schemas(false))
                  AND table_name IN ('loginHistory', 'loginhistory')
                LIMIT 1");
            using var reader = await db.Execute(cmd);
            return await reader.ReadAsync();
        }

        private static async Task TryAddMissingColumns(IDb db)
        {
            var columns = new (string name, string ddl)[]
            {
                ("orgId", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS ""orgId"" BIGINT NOT NULL DEFAULT 0"),
                ("locationId", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS ""locationId"" BIGINT NOT NULL DEFAULT 0"),
                ("userId", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS ""userId"" BIGINT NOT NULL DEFAULT 0"),
                ("userName", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS ""userName"" VARCHAR(255) DEFAULT ''"),
                ("identifier", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS identifier VARCHAR(255) DEFAULT ''"),
                ("role", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS role VARCHAR(64) DEFAULT ''"),
                ("outlet", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS outlet VARCHAR(255) DEFAULT ''"),
                ("eventName", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS ""eventName"" VARCHAR(32) NOT NULL DEFAULT 'Login'"),
                ("success", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS success BOOLEAN NOT NULL DEFAULT FALSE"),
                ("reason", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS reason VARCHAR(128) DEFAULT ''"),
                ("ipAddress", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS ""ipAddress"" VARCHAR(64) DEFAULT ''"),
                ("userAgent", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS ""userAgent"" TEXT DEFAULT ''"),
                ("device", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS device VARCHAR(128) DEFAULT ''"),
                ("acceptLanguage", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS ""acceptLanguage"" VARCHAR(128) DEFAULT ''"),
                ("city", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS city VARCHAR(128) DEFAULT ''"),
                ("region", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS region VARCHAR(128) DEFAULT ''"),
                ("country", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS country VARCHAR(128) DEFAULT ''"),
                ("location", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS location VARCHAR(255) DEFAULT ''"),
                ("createdon", @"ALTER TABLE ""loginHistory"" ADD COLUMN IF NOT EXISTS createdon TIMESTAMPTZ NOT NULL DEFAULT NOW()"),
            };
            foreach (var column in columns)
            {
                if (await ColumnExists(db, column.name)) continue;
                try
                {
                    await db.ExecuteNonQuery(db.GetCommand(column.ddl));
                }
                catch
                {
                    // A database user without DDL rights must still be able to read existing rows.
                }
            }
        }

        private static async Task<bool> ColumnExists(IDb db, string column)
        {
            var cmd = db.GetCommand(@"
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = ANY (current_schemas(false))
                  AND table_name IN ('loginHistory', 'loginhistory')
                  AND column_name IN (@c, lower(@c))
                LIMIT 1");
            db.AddParameter(cmd, "c", DbTypes.Types.String).Value = column;
            using var reader = await db.Execute(cmd);
            return await reader.ReadAsync();
        }

        private static async Task TryCreateIndex(IDb db, string sql)
        {
            try
            {
                await db.ExecuteNonQuery(db.GetCommand(sql));
            }
            catch
            {
                // Index creation is optional when the app role cannot run DDL.
            }
        }

        private static LoginHistory Map(DbDataReader reader)
        {
            return new LoginHistory
            {
                id = ReadLong(reader, "id"),
                orgId = ReadLong(reader, "orgId"),
                locationId = ReadLong(reader, "locationId"),
                userId = ReadLong(reader, "userId"),
                userName = ReadString(reader, "userName"),
                identifier = ReadString(reader, "identifier"),
                role = ReadString(reader, "role"),
                outlet = ReadString(reader, "outlet"),
                eventName = ReadString(reader, "eventName"),
                success = ReadBool(reader, "success"),
                reason = ReadString(reader, "reason"),
                ipAddress = ReadString(reader, "ipAddress"),
                userAgent = ReadString(reader, "userAgent"),
                device = ReadString(reader, "device"),
                acceptLanguage = ReadString(reader, "acceptLanguage"),
                city = ReadString(reader, "city"),
                region = ReadString(reader, "region"),
                country = ReadString(reader, "country"),
                location = ReadString(reader, "location"),
                createdon = ReadUtc(reader, "createdon"),
            };
        }

        private static long ReadLong(DbDataReader reader, string column)
        {
            if (!HasColumn(reader, column)) return 0;
            var value = reader[column];
            return value == null || value == DBNull.Value ? 0 : Convert.ToInt64(value);
        }

        private static string ReadString(DbDataReader reader, string column)
        {
            if (!HasColumn(reader, column)) return "";
            var value = reader[column];
            return value == null || value == DBNull.Value ? "" : value.ToString() ?? "";
        }

        private static bool ReadBool(DbDataReader reader, string column)
        {
            if (!HasColumn(reader, column)) return false;
            var value = reader[column];
            if (value == null || value == DBNull.Value) return false;
            if (value is bool b) return b;
            var text = value.ToString()?.Trim() ?? "";
            if (bool.TryParse(text, out var parsed)) return parsed;
            if (text == "1" || text.Equals("t", StringComparison.OrdinalIgnoreCase) || text.Equals("yes", StringComparison.OrdinalIgnoreCase))
                return true;
            return false;
        }

        private static DateTime ReadUtc(DbDataReader reader, string column)
        {
            if (!HasColumn(reader, column)) return DateTime.UtcNow;
            var value = reader[column];
            if (value == null || value == DBNull.Value) return DateTime.UtcNow;
            if (value is DateTimeOffset dto) return dto.UtcDateTime;
            var parsed = Convert.ToDateTime(value);
            return parsed.Kind == DateTimeKind.Utc ? parsed : DateTime.SpecifyKind(parsed, DateTimeKind.Utc);
        }

        private static bool HasColumn(DbDataReader reader, string column)
        {
            for (var i = 0; i < reader.FieldCount; i++)
            {
                if (string.Equals(reader.GetName(i), column, StringComparison.OrdinalIgnoreCase))
                    return true;
            }
            return false;
        }

        private static string Truncate(string? value, int max)
        {
            var text = (value ?? "").Trim();
            return text.Length <= max ? text : text[..max];
        }
    }
}
