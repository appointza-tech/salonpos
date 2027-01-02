using Krios.Models.Krios;
using Krios.Utils;
using System.Data.Common;

namespace Krios.Services.Krios
{
    public class FrequentPosService
    {
        private readonly IDbProvider dbprovider;
        private readonly RequestState requeststate;
        private readonly ServiceService serviceService;
        private readonly UserService userService;
        private readonly IHttpContextAccessor httpContextAccessor;
        private static bool pinsReady;

        public FrequentPosService(
            IDbProvider dbprovider,
            RequestState requeststate,
            ServiceService serviceService,
            UserService userService,
            IHttpContextAccessor httpContextAccessor)
        {
            this.dbprovider = dbprovider;
            this.requeststate = requeststate;
            this.serviceService = serviceService;
            this.userService = userService;
            this.httpContextAccessor = httpContextAccessor;
        }

        public async Task<FrequentServicesRes> Frequent(FrequentServicesReq req)
        {
            if (req.orgId <= 0)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Organisation is required.");
            if (req.locationId <= 0)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Pick an outlet.");

            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await EnsurePinsTable(db);

            var services = await serviceService.SelectTransaction(db, new ServiceSelectReq { orgId = req.orgId });
            var outletServices = services
                .Where(s => s.locationId == req.locationId)
                .Select(ToCandidate)
                .ToList();
            var orgServices = services.Select(ToCandidate).ToList();
            var pins = await LoadPins(db, req.orgId, req.locationId);
            var from = SalonClock.Today().AddDays(-FrequentPosServices.LookbackDays);
            var outletCounts = FrequentPosServices.CountNames(await LoadPaidItems(db, req.orgId, req.locationId, from));
            var orgCounts = outletCounts.Count > 0
                ? new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase)
                : FrequentPosServices.CountNames(await LoadPaidItems(db, req.orgId, 0, from));

            var ranked = FrequentPosServices.Rank(
                outletServices,
                orgServices,
                pins,
                outletCounts,
                orgCounts,
                req.limit > 0 ? req.limit : FrequentPosServices.DefaultLimit);

            return new FrequentServicesRes
            {
                items = ranked.Select(r => new FrequentServiceItem
                {
                    serviceId = r.serviceId,
                    name = r.name,
                    count = r.count,
                    pinned = r.pinned,
                }).ToList(),
                pinnedIds = pins,
            };
        }

        public async Task<FrequentServicesRes> SetPin(PinFrequentServiceReq req)
        {
            await EnsureOwnerOrAdmin();
            if (req.orgId <= 0 || req.locationId <= 0 || req.serviceId <= 0)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Organisation, outlet and service are required.");

            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await EnsurePinsTable(db);

            var services = await serviceService.SelectTransaction(db, new ServiceSelectReq { id = req.serviceId, orgId = req.orgId });
            var service = services.FirstOrDefault();
            if (service == null || service.orgId != req.orgId)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Service not found in this organisation.");
            if (service.locationId > 0 && service.locationId != req.locationId)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Service does not belong to this outlet.");

            if (req.pinned)
            {
                var insert = db.GetCommand(@"
                    INSERT INTO ""posServicePins"" (""orgId"", ""locationId"", ""serviceId"", ""sortOrder"", createdby, createdon)
                    SELECT @orgId, @locationId, @serviceId, COALESCE((SELECT MAX(""sortOrder"") FROM ""posServicePins"" WHERE ""orgId"" = @orgId AND ""locationId"" = @locationId), 0) + 1, @createdby, @createdon
                    WHERE NOT EXISTS (
                        SELECT 1 FROM ""posServicePins""
                        WHERE ""orgId"" = @orgId AND ""locationId"" = @locationId AND ""serviceId"" = @serviceId
                    )");
                db.AddParameter(insert, "orgId", DbTypes.Types.Long).Value = req.orgId;
                db.AddParameter(insert, "locationId", DbTypes.Types.Long).Value = req.locationId;
                db.AddParameter(insert, "serviceId", DbTypes.Types.Long).Value = req.serviceId;
                db.AddParameter(insert, "createdby", DbTypes.Types.String).Value =
                    requeststate.usercontext.id > 0 ? requeststate.usercontext.id.ToString() : "system";
                db.AddParameter(insert, "createdon", DbTypes.Types.Date).Value = SalonClock.Today();
                await db.ExecuteNonQuery(insert);
            }
            else
            {
                var delete = db.GetCommand(@"
                    DELETE FROM ""posServicePins""
                    WHERE ""orgId"" = @orgId AND ""locationId"" = @locationId AND ""serviceId"" = @serviceId");
                db.AddParameter(delete, "orgId", DbTypes.Types.Long).Value = req.orgId;
                db.AddParameter(delete, "locationId", DbTypes.Types.Long).Value = req.locationId;
                db.AddParameter(delete, "serviceId", DbTypes.Types.Long).Value = req.serviceId;
                await db.ExecuteNonQuery(delete);
            }

            return await Frequent(new FrequentServicesReq
            {
                orgId = req.orgId,
                locationId = req.locationId,
                limit = FrequentPosServices.DefaultLimit,
            });
        }

        private async Task EnsureOwnerOrAdmin()
        {
            var current = httpContextAccessor.HttpContext.GetCurrentUser();
            if (current.IsSuperAdmin) return;
            var users = await userService.Select(new UserSelectReq { id = current.UserId, orgId = current.OrgId });
            var role = users.FirstOrDefault()?.role ?? current.Role;
            if (!ExpenseApproval.IsOwnerOrAdmin(role) && ScreenAccess.NormalizeCode(role) != "ADMIN")
                throw new AppException(AppException.ErrorCodes.BadRequest, "Only Owner or Admin can pin POS shortcuts.");
        }

        public static async Task EnsurePinsTable(IDb db)
        {
            if (pinsReady) return;
            var cmd = db.GetCommand(@"
                CREATE TABLE IF NOT EXISTS ""posServicePins"" (
                  id BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
                  ""orgId"" BIGINT NOT NULL,
                  ""locationId"" BIGINT NOT NULL,
                  ""serviceId"" BIGINT NOT NULL,
                  ""sortOrder"" INT DEFAULT 0,
                  createdby VARCHAR(255),
                  createdon DATE
                );
                CREATE UNIQUE INDEX IF NOT EXISTS idx_pos_pins_unique
                  ON ""posServicePins"" (""orgId"", ""locationId"", ""serviceId"");
            ");
            await db.ExecuteNonQuery(cmd);
            pinsReady = true;
        }

        private static async Task<List<long>> LoadPins(IDb db, long orgId, long locationId)
        {
            var cmd = db.GetCommand(@"
                SELECT ""serviceId"" FROM ""posServicePins""
                WHERE ""orgId"" = @orgId AND ""locationId"" = @locationId
                ORDER BY ""sortOrder"", id");
            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = orgId;
            db.AddParameter(cmd, "locationId", DbTypes.Types.Long).Value = locationId;
            var ids = new List<long>();
            using DbDataReader reader = await db.Execute(cmd);
            while (await reader.ReadAsync())
                ids.Add(Convert.ToInt64(reader["serviceId"]));
            return ids;
        }

        private static async Task<List<string>> LoadPaidItems(IDb db, long orgId, long locationId, DateTime from)
        {
            var sql = @"
                SELECT items FROM invoices
                WHERE ""orgId"" = @orgId
                  AND status = 'Paid'
                  AND date >= @from";
            if (locationId > 0)
                sql += @" AND ""locationId"" = @locationId";
            var cmd = db.GetCommand(sql);
            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = orgId;
            db.AddParameter(cmd, "from", DbTypes.Types.Date).Value = from;
            if (locationId > 0)
                db.AddParameter(cmd, "locationId", DbTypes.Types.Long).Value = locationId;
            var items = new List<string>();
            using DbDataReader reader = await db.Execute(cmd);
            while (await reader.ReadAsync())
                items.Add(reader["items"]?.ToString() ?? "");
            return items;
        }

        private static FrequentServiceCandidate ToCandidate(Service service) => new()
        {
            id = service.id,
            name = service.name ?? "",
            locationId = service.locationId,
            active = service.active ?? "Yes",
        };
    }
}
