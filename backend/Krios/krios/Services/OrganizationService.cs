using Krios.Models.Krios;
using Krios.Utils;
using Microsoft.Extensions.Caching.Memory;
using System.Data.Common;
using DbCommand = System.Data.Common.DbCommand;

namespace Krios.Services.Krios
{
    public class OrganizationService
    {
        private readonly IDbProvider dbprovider;
        private readonly IQueryBuilderProvider querybuilderprovider;
        private readonly RequestState requeststate;
        private readonly AssetService assetService;
        private readonly IMemoryCache memoryCache;
        private readonly LocationService locationService;
        private static bool logoColumnReady;
        private static bool planColumnReady;
        private static bool themeColumnReady;

        public OrganizationService(
            IDbProvider dbprovider,
            IQueryBuilderProvider querybuilderprovider,
            RequestState requeststate,
            AssetService assetService,
            IMemoryCache memoryCache,
            LocationService locationService)
        {
            this.dbprovider = dbprovider;
            this.querybuilderprovider = querybuilderprovider;
            this.requeststate = requeststate;
            this.assetService = assetService;
            this.memoryCache = memoryCache;
            this.locationService = locationService;
        }

        public async Task<List<Organization>> Select(OrganizationSelectReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await EnsureLogoColumn(db);
            await EnsurePlanColumn(db);
            await EnsureThemeColumns(db);
            return await SelectTransaction(db, req);
        }

        public async Task<List<Organization>> SelectTransaction(IDb db, OrganizationSelectReq req)
        {
            await EnsureLogoColumn(db);
            await EnsurePlanColumn(db);
            await EnsureThemeColumns(db);
            const string query = @"
                SELECT
                    id, ""orgId"", ""locationId"", name, slug, domain, website,
                    ""businessType"", ""brandColor"", logo, ""pointsPerRupee"", ""rupeesPerPoint"",
                    ""whatsappPhoneNumberId"", ""whatsappBusinessAccountId"", ""whatsappDisplayNumber"",
                    ""whatsappApiKey"", ""whatsappWebhookToken"", ""whatsappApiVersion"", ""whatsappConnected"",
                    status, plan, createdby, createdon, updatedby, updatedon,
                    ""earnUnitRupees"", ""pointsPerUnit"", ""loyaltyMinSpend"",
                    ""rewardWheelWeights"", ""rewardScratchWeights"", ""rewardCustomerTierWeights"",
                    ""publicBookingShowPrizeWheel"", ""publicBookingShowScratchCard"", ""walkInRewardMode"", ""bookingRules"", ""referralRules"", ""growthClaimPool"", ""billSettings"",
                    theme, ""customerSharing"", ""googleReviewMinRating""
                FROM organizations
            ";

            var qb = querybuilderprovider.GetQueryBuilder(query);

            if (req.id > 0)
                qb.AddParameter("id", "=", "id", req.id, DbTypes.Types.Long);
            if (req.orgId > 0)
                qb.AddParameter(@"""orgId""", "=", "orgId", req.orgId, DbTypes.Types.Long);
            if (req.locationId > 0)
                qb.AddParameter(@"""locationId""", "=", "locationId", req.locationId, DbTypes.Types.Long);
            if (!string.IsNullOrWhiteSpace(req.slug))
                qb.AddParameter("slug", "=", "slug", req.slug, DbTypes.Types.String);
            if (!string.IsNullOrWhiteSpace(req.status))
                qb.AddParameter("status", "=", "status", req.status, DbTypes.Types.String);
            else
                qb.AddParameter("status", "<>", "status", "Inactive", DbTypes.Types.String);

            if (!string.IsNullOrWhiteSpace(req.search))
            {
                qb.AddParameter("name", "ILIKE", "name", $"%{req.search}%", DbTypes.Types.String);
            }

            qb.AddOrderBy(QueryBuilder.Order.ASC, "id");
            var command = qb.GetCommand(db);

            var result = new List<Organization>();
            using DbDataReader reader = await db.Execute(command);
            while (await reader.ReadAsync())
                result.Add(MapOrganization(reader));

            return result;
        }

        public async Task<Organization> Insert(Organization org)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await InsertTransaction(db, org);
            return org;
        }

        public async Task InsertTransaction(IDb db, Organization org)
        {
            await EnsureLogoColumn(db);
            await EnsurePlanColumn(db);
            await EnsureThemeColumns(db);
            const string query = @"
                INSERT INTO organizations (
                    ""orgId"", ""locationId"", name, slug, domain, website,
                    ""businessType"", ""brandColor"", logo, ""pointsPerRupee"", ""rupeesPerPoint"",
                    ""whatsappPhoneNumberId"", ""whatsappBusinessAccountId"", ""whatsappDisplayNumber"",
                    ""whatsappApiKey"", ""whatsappWebhookToken"", ""whatsappApiVersion"", ""whatsappConnected"",
                    status, plan, createdby, createdon, updatedby, updatedon,
                    ""earnUnitRupees"", ""pointsPerUnit"", ""loyaltyMinSpend"",
                    ""rewardWheelWeights"", ""rewardScratchWeights"", ""rewardCustomerTierWeights"",
                    ""publicBookingShowPrizeWheel"", ""publicBookingShowScratchCard"", ""walkInRewardMode"", ""bookingRules"", ""referralRules"", ""growthClaimPool"", ""billSettings"",
                    theme, ""customerSharing"", ""googleReviewMinRating""
                )
                VALUES (
                    @orgId, @locationId, @name, @slug, @domain, @website,
                    @businessType, @brandColor, @logo, @pointsPerRupee, @rupeesPerPoint,
                    @whatsappPhoneNumberId, @whatsappBusinessAccountId, @whatsappDisplayNumber,
                    @whatsappApiKey, @whatsappWebhookToken, @whatsappApiVersion, @whatsappConnected,
                    @status, @plan, @createdby, @createdon, @updatedby, @updatedon,
                    @earnUnitRupees, @pointsPerUnit, @loyaltyMinSpend,
                    @rewardWheelWeights, @rewardScratchWeights, @rewardCustomerTierWeights,
                    @publicBookingShowPrizeWheel, @publicBookingShowScratchCard, @walkInRewardMode, @bookingRules, @referralRules, @growthClaimPool, @billSettings,
                    @theme, @customerSharing, @googleReviewMinRating
                )
                RETURNING id;
            ";

            var today = DateTime.UtcNow.Date;
            var actor = requeststate.usercontext.id > 0 ? requeststate.usercontext.id.ToString() : "system";
            org.status = string.IsNullOrWhiteSpace(org.status) ? "Active" : org.status;
            org.plan = NormalizePlan(org.plan);
            org.createdon = today;
            org.updatedon = today;
            org.createdby = actor;
            org.updatedby = actor;

            var pendingLogo = org.logo;
            if (!string.IsNullOrWhiteSpace(pendingLogo) && pendingLogo.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
                org.logo = "";

            var cmd = db.GetCommand(query);
            BindOrganizationParameters(cmd, db, org, includeId: false);

            using var reader = await db.Execute(cmd);
            if (await reader.ReadAsync())
            {
                org.id = Convert.ToInt64(reader["id"]);
                if (org.orgId <= 0)
                    org.orgId = org.id;
            }

            if (org.orgId <= 0)
            {
                var sync = db.GetCommand(@"UPDATE organizations SET ""orgId"" = @orgId WHERE id = @id");
                db.AddParameter(sync, "orgId", DbTypes.Types.Long).Value = org.id;
                db.AddParameter(sync, "id", DbTypes.Types.Long).Value = org.id;
                await db.ExecuteNonQuery(sync);
                org.orgId = org.id;
            }

            if (!string.IsNullOrWhiteSpace(pendingLogo) && pendingLogo.StartsWith("data:", StringComparison.OrdinalIgnoreCase))
            {
                org.logo = await assetService.StoreImageId(db, org.orgId, pendingLogo, "logo");
                var setLogo = db.GetCommand(@"UPDATE organizations SET logo = @logo WHERE id = @id");
                db.AddParameter(setLogo, "logo", DbTypes.Types.String).Value = org.logo;
                db.AddParameter(setLogo, "id", DbTypes.Types.Long).Value = org.id;
                await db.ExecuteNonQuery(setLogo);
            }
        }

        public async Task<Organization> Update(Organization org)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await UpdateTransaction(db, org);
            var orgKey = org.orgId > 0 ? org.orgId : org.id;
            await PublicBootstrapCache.EvictForOrgAsync(memoryCache, locationService, orgKey, org.slug);
            return org;
        }

        public async Task UpdateTransaction(IDb db, Organization org)
        {
            await EnsureLogoColumn(db);
            await EnsurePlanColumn(db);
            await EnsureThemeColumns(db);
            var requestedLogo = (org.logo ?? "").Trim();
            var storedLogo = await assetService.StoreImageId(db, org.orgId > 0 ? org.orgId : org.id, org.logo, "logo");
            // Bill-settings saves can re-post a bad/oversized data URL; keep the DB logo instead of clearing it.
            if (string.IsNullOrEmpty(storedLogo) &&
                requestedLogo.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase))
            {
                org.logo = await ReadExistingLogo(db, org.id);
            }
            else
            {
                org.logo = storedLogo;
            }
            org.plan = NormalizePlan(org.plan);
            const string query = @"
                UPDATE organizations SET
                    ""orgId"" = @orgId,
                    ""locationId"" = @locationId,
                    name = @name,
                    slug = @slug,
                    domain = @domain,
                    website = @website,
                    ""businessType"" = @businessType,
                    ""brandColor"" = @brandColor,
                    logo = @logo,
                    ""pointsPerRupee"" = @pointsPerRupee,
                    ""rupeesPerPoint"" = @rupeesPerPoint,
                    ""whatsappPhoneNumberId"" = @whatsappPhoneNumberId,
                    ""whatsappBusinessAccountId"" = @whatsappBusinessAccountId,
                    ""whatsappDisplayNumber"" = @whatsappDisplayNumber,
                    ""whatsappApiKey"" = @whatsappApiKey,
                    ""whatsappWebhookToken"" = @whatsappWebhookToken,
                    ""whatsappApiVersion"" = @whatsappApiVersion,
                    ""whatsappConnected"" = @whatsappConnected,
                    status = @status,
                    plan = @plan,
                    updatedby = @updatedby,
                    updatedon = @updatedon,
                    ""earnUnitRupees"" = @earnUnitRupees,
                    ""pointsPerUnit"" = @pointsPerUnit,
                    ""loyaltyMinSpend"" = @loyaltyMinSpend,
                    ""rewardWheelWeights"" = @rewardWheelWeights,
                    ""rewardScratchWeights"" = @rewardScratchWeights,
                    ""rewardCustomerTierWeights"" = @rewardCustomerTierWeights,
                    ""publicBookingShowPrizeWheel"" = @publicBookingShowPrizeWheel,
                    ""publicBookingShowScratchCard"" = @publicBookingShowScratchCard,
                    ""walkInRewardMode"" = @walkInRewardMode,
                    ""bookingRules"" = @bookingRules,
                    ""referralRules"" = @referralRules,
                    ""growthClaimPool"" = @growthClaimPool,
                    ""billSettings"" = @billSettings,
                    theme = @theme,
                    ""customerSharing"" = @customerSharing,
                    ""googleReviewMinRating"" = @googleReviewMinRating
                WHERE id = @id
            ";

            org.updatedon = DateTime.UtcNow.Date;
            org.updatedby = requeststate.usercontext.id > 0 ? requeststate.usercontext.id.ToString() : org.updatedby;

            var cmd = db.GetCommand(query);
            BindOrganizationParameters(cmd, db, org, includeId: true);
            await db.ExecuteNonQuery(cmd);
        }

        public async Task<bool> Delete(OrganizationDeleteReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            return await DeleteTransaction(db, req);
        }

        public async Task<bool> DeleteTransaction(IDb db, OrganizationDeleteReq req)
        {
            const string query = @"
                UPDATE organizations
                SET status = 'Inactive',
                    updatedby = @updatedby,
                    updatedon = @updatedon
                WHERE id = @id
            ";

            var cmd = db.GetCommand(query);
            db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = req.id;
            db.AddParameter(cmd, "updatedby", DbTypes.Types.String).Value =
                requeststate.usercontext.id > 0 ? requeststate.usercontext.id.ToString() : "system";
            db.AddParameter(cmd, "updatedon", DbTypes.Types.Date).Value = DateTime.UtcNow.Date;
            return await db.ExecuteNonQuery(cmd) > 0;
        }

        private static Organization MapOrganization(DbDataReader reader)
        {
            return new Organization
            {
                id = ReadLong(reader, "id"),
                orgId = ReadLong(reader, "orgId"),
                locationId = ReadLong(reader, "locationId"),
                name = reader["name"]?.ToString() ?? "",
                slug = reader["slug"]?.ToString() ?? "",
                domain = reader["domain"]?.ToString() ?? "",
                website = reader["website"]?.ToString() ?? "",
                businessType = reader["businessType"]?.ToString() ?? "",
                brandColor = reader["brandColor"]?.ToString() ?? "",
                logo = ReadString(reader, "logo"),
                pointsPerRupee = ReadDecimal(reader, "pointsPerRupee"),
                rupeesPerPoint = ReadDecimal(reader, "rupeesPerPoint"),
                whatsappPhoneNumberId = reader["whatsappPhoneNumberId"]?.ToString() ?? "",
                whatsappBusinessAccountId = reader["whatsappBusinessAccountId"]?.ToString() ?? "",
                whatsappDisplayNumber = reader["whatsappDisplayNumber"]?.ToString() ?? "",
                whatsappApiKey = reader["whatsappApiKey"]?.ToString() ?? "",
                whatsappWebhookToken = reader["whatsappWebhookToken"]?.ToString() ?? "",
                whatsappApiVersion = reader["whatsappApiVersion"]?.ToString() ?? "",
                whatsappConnected = reader["whatsappConnected"]?.ToString() ?? "",
                status = reader["status"]?.ToString() ?? "",
                plan = NormalizePlan(ReadString(reader, "plan")),
                createdby = reader["createdby"]?.ToString() ?? "",
                createdon = ReadDate(reader, "createdon"),
                updatedby = reader["updatedby"]?.ToString() ?? "",
                updatedon = ReadDate(reader, "updatedon"),
                earnUnitRupees = ReadDecimal(reader, "earnUnitRupees"),
                pointsPerUnit = ReadDecimal(reader, "pointsPerUnit"),
                loyaltyMinSpend = ReadDecimal(reader, "loyaltyMinSpend"),
                rewardWheelWeights = reader["rewardWheelWeights"]?.ToString() ?? "",
                rewardScratchWeights = reader["rewardScratchWeights"]?.ToString() ?? "",
                rewardCustomerTierWeights = reader["rewardCustomerTierWeights"]?.ToString() ?? "",
                publicBookingShowPrizeWheel = reader["publicBookingShowPrizeWheel"]?.ToString() ?? "",
                publicBookingShowScratchCard = reader["publicBookingShowScratchCard"]?.ToString() ?? "",
                walkInRewardMode = reader["walkInRewardMode"]?.ToString() ?? "",
                bookingRules = ReadString(reader, "bookingRules"),
                referralRules = ReadString(reader, "referralRules"),
                growthClaimPool = ReadString(reader, "growthClaimPool"),
                billSettings = ReadString(reader, "billSettings"),
                theme = ReadString(reader, "theme"),
                customerSharing = CustomerSharing.Normalize(ReadString(reader, "customerSharing")),
                googleReviewMinRating = NormalizeGoogleReviewMinRating(ReadLongSafe(reader, "googleReviewMinRating", 4)),
            };
        }

        private static void BindOrganizationParameters(DbCommand cmd, IDb db, Organization org, bool includeId)
        {
            if (includeId)
                db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = org.id;

            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = org.orgId;
            db.AddParameter(cmd, "locationId", DbTypes.Types.Long).Value = org.locationId;
            db.AddParameter(cmd, "name", DbTypes.Types.String).Value = org.name ?? "";
            db.AddParameter(cmd, "slug", DbTypes.Types.String).Value = org.slug ?? "";
            db.AddParameter(cmd, "domain", DbTypes.Types.String).Value = org.domain ?? "";
            db.AddParameter(cmd, "website", DbTypes.Types.String).Value = org.website ?? "";
            db.AddParameter(cmd, "businessType", DbTypes.Types.String).Value = org.businessType ?? "";
            db.AddParameter(cmd, "brandColor", DbTypes.Types.String).Value = org.brandColor ?? "";
            db.AddParameter(cmd, "logo", DbTypes.Types.String).Value = (org.logo ?? "").Trim();
            db.AddParameter(cmd, "pointsPerRupee", DbTypes.Types.Decimal).Value = org.pointsPerRupee;
            db.AddParameter(cmd, "rupeesPerPoint", DbTypes.Types.Decimal).Value = org.rupeesPerPoint;
            db.AddParameter(cmd, "whatsappPhoneNumberId", DbTypes.Types.String).Value = org.whatsappPhoneNumberId ?? "";
            db.AddParameter(cmd, "whatsappBusinessAccountId", DbTypes.Types.String).Value = org.whatsappBusinessAccountId ?? "";
            db.AddParameter(cmd, "whatsappDisplayNumber", DbTypes.Types.String).Value = org.whatsappDisplayNumber ?? "";
            db.AddParameter(cmd, "whatsappApiKey", DbTypes.Types.String).Value = org.whatsappApiKey ?? "";
            db.AddParameter(cmd, "whatsappWebhookToken", DbTypes.Types.String).Value = org.whatsappWebhookToken ?? "";
            db.AddParameter(cmd, "whatsappApiVersion", DbTypes.Types.String).Value = org.whatsappApiVersion ?? "";
            db.AddParameter(cmd, "whatsappConnected", DbTypes.Types.String).Value = org.whatsappConnected ?? "";
            db.AddParameter(cmd, "status", DbTypes.Types.String).Value = org.status ?? "";
            db.AddParameter(cmd, "plan", DbTypes.Types.String).Value = NormalizePlan(org.plan);
            db.AddParameter(cmd, "createdby", DbTypes.Types.String).Value = org.createdby ?? "";
            db.AddParameter(cmd, "createdon", DbTypes.Types.Date).Value = org.createdon ?? DateTime.UtcNow.Date;
            db.AddParameter(cmd, "updatedby", DbTypes.Types.String).Value = org.updatedby ?? "";
            db.AddParameter(cmd, "updatedon", DbTypes.Types.Date).Value = org.updatedon ?? DateTime.UtcNow.Date;
            db.AddParameter(cmd, "earnUnitRupees", DbTypes.Types.Decimal).Value = org.earnUnitRupees;
            db.AddParameter(cmd, "pointsPerUnit", DbTypes.Types.Decimal).Value = org.pointsPerUnit;
            db.AddParameter(cmd, "loyaltyMinSpend", DbTypes.Types.Decimal).Value = org.loyaltyMinSpend;
            db.AddParameter(cmd, "rewardWheelWeights", DbTypes.Types.String).Value = org.rewardWheelWeights ?? "";
            db.AddParameter(cmd, "rewardScratchWeights", DbTypes.Types.String).Value = org.rewardScratchWeights ?? "";
            db.AddParameter(cmd, "rewardCustomerTierWeights", DbTypes.Types.String).Value = org.rewardCustomerTierWeights ?? "";
            db.AddParameter(cmd, "publicBookingShowPrizeWheel", DbTypes.Types.String).Value = org.publicBookingShowPrizeWheel ?? "";
            db.AddParameter(cmd, "publicBookingShowScratchCard", DbTypes.Types.String).Value = org.publicBookingShowScratchCard ?? "";
            db.AddParameter(cmd, "walkInRewardMode", DbTypes.Types.String).Value = org.walkInRewardMode ?? "";
            db.AddParameter(cmd, "bookingRules", DbTypes.Types.String).Value = org.bookingRules ?? "";
            db.AddParameter(cmd, "referralRules", DbTypes.Types.String).Value = org.referralRules ?? "";
            db.AddParameter(cmd, "growthClaimPool", DbTypes.Types.String).Value = org.growthClaimPool ?? "";
            db.AddParameter(cmd, "billSettings", DbTypes.Types.String).Value = org.billSettings ?? "";
            db.AddParameter(cmd, "theme", DbTypes.Types.String).Value = org.theme ?? "";
            db.AddParameter(cmd, "customerSharing", DbTypes.Types.String).Value = CustomerSharing.Normalize(org.customerSharing);
            db.AddParameter(cmd, "googleReviewMinRating", DbTypes.Types.Long).Value = NormalizeGoogleReviewMinRating(org.googleReviewMinRating);
        }

        public static long NormalizeGoogleReviewMinRating(long value)
        {
            if (value < 1) return 4;
            if (value > 5) return 5;
            return value;
        }

        private static async Task EnsureLogoColumn(IDb db)
        {
            if (logoColumnReady) return;
            var cmd = db.GetCommand(@"ALTER TABLE organizations ADD COLUMN IF NOT EXISTS logo TEXT;");
            await db.ExecuteNonQuery(cmd);
            var bill = db.GetCommand(@"ALTER TABLE organizations ADD COLUMN IF NOT EXISTS ""billSettings"" TEXT;");
            await db.ExecuteNonQuery(bill);
            var walkIn = db.GetCommand(@"ALTER TABLE organizations ADD COLUMN IF NOT EXISTS ""walkInRewardMode"" text DEFAULT '';");
            await db.ExecuteNonQuery(walkIn);
            logoColumnReady = true;
        }

        private static async Task EnsureThemeColumns(IDb db)
        {
            if (themeColumnReady) return;
            var theme = db.GetCommand(@"ALTER TABLE organizations ADD COLUMN IF NOT EXISTS theme TEXT DEFAULT '';");
            await db.ExecuteNonQuery(theme);
            var sharing = db.GetCommand(@"ALTER TABLE organizations ADD COLUMN IF NOT EXISTS ""customerSharing"" TEXT DEFAULT 'shared';");
            await db.ExecuteNonQuery(sharing);
            var googleMin = db.GetCommand(@"ALTER TABLE organizations ADD COLUMN IF NOT EXISTS ""googleReviewMinRating"" BIGINT DEFAULT 4;");
            await db.ExecuteNonQuery(googleMin);
            themeColumnReady = true;
        }

        private static async Task EnsurePlanColumn(IDb db)
        {
            if (planColumnReady) return;
            try
            {
                var cmd = db.GetCommand(@"ALTER TABLE organizations ADD COLUMN IF NOT EXISTS plan VARCHAR(255) DEFAULT 'Growth';");
                await db.ExecuteNonQuery(cmd);
                planColumnReady = true;
            }
            catch
            {
                // Column may already exist; Map uses a safe reader.
            }
        }

        private static string NormalizePlan(string? plan)
        {
            var raw = (plan ?? "").Trim();
            if (raw.Equals("Starter", StringComparison.OrdinalIgnoreCase)) return "Starter";
            if (raw.Equals("Enterprise", StringComparison.OrdinalIgnoreCase)) return "Enterprise";
            return "Growth";
        }

        private static async Task<string> ReadExistingLogo(IDb db, long id)
        {
            if (id <= 0) return "";
            var cmd = db.GetCommand(@"SELECT logo FROM organizations WHERE id = @id");
            db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = id;
            using var reader = await db.Execute(cmd);
            if (await reader.ReadAsync())
                return reader["logo"]?.ToString() ?? "";
            return "";
        }

        private static string ReadString(DbDataReader reader, string column)
        {
            try
            {
                var value = reader[column];
                return value == DBNull.Value ? "" : value?.ToString() ?? "";
            }
            catch
            {
                return "";
            }
        }

        private static long ReadLong(DbDataReader reader, string column)
        {
            var value = reader[column];
            return value == DBNull.Value ? 0 : Convert.ToInt64(value);
        }

        private static long ReadLongSafe(DbDataReader reader, string column, long fallback)
        {
            try
            {
                var value = reader[column];
                return value == DBNull.Value ? fallback : Convert.ToInt64(value);
            }
            catch
            {
                return fallback;
            }
        }

        private static decimal ReadDecimal(DbDataReader reader, string column)
        {
            var value = reader[column];
            return value == DBNull.Value ? 0 : Convert.ToDecimal(value);
        }

        private static DateTime? ReadDate(DbDataReader reader, string column)
        {
            var value = reader[column];
            return value == DBNull.Value ? null : Convert.ToDateTime(value);
        }
    }
}
