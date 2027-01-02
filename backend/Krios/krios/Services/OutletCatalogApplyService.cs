using Krios.Models.Krios;
using Krios.Utils;

namespace Krios.Services.Krios
{
    public class OutletCatalogApplyService
    {
        private readonly IDbProvider dbprovider;
        private readonly ServiceService serviceService;
        private readonly InventoryService inventoryService;
        private readonly LocationService locationService;
        private readonly UserService userService;
        private readonly IHttpContextAccessor httpContextAccessor;

        public OutletCatalogApplyService(
            IDbProvider dbprovider,
            ServiceService serviceService,
            InventoryService inventoryService,
            LocationService locationService,
            UserService userService,
            IHttpContextAccessor httpContextAccessor)
        {
            this.dbprovider = dbprovider;
            this.serviceService = serviceService;
            this.inventoryService = inventoryService;
            this.locationService = locationService;
            this.userService = userService;
            this.httpContextAccessor = httpContextAccessor;
        }

        public Task<ApplyToOutletsRes> ApplyServices(ApplyToOutletsReq req) =>
            Apply(req, copyInventory: false);

        public Task<ApplyToOutletsRes> ApplyInventory(ApplyToOutletsReq req) =>
            Apply(req, copyInventory: true);

        private async Task<ApplyToOutletsRes> Apply(ApplyToOutletsReq req, bool copyInventory)
        {
            var orgId = req.orgId;
            if (orgId <= 0)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Organisation is required.");

            var itemIds = (req.itemIds ?? new List<long>()).Where(id => id > 0).Distinct().ToList();
            var targetIds = (req.targetLocationIds ?? new List<long>()).Where(id => id > 0).Distinct().ToList();
            if (itemIds.Count == 0)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Pick at least one item to apply.");
            if (targetIds.Count == 0)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Pick at least one target outlet.");

            await EnsureCallerMayTarget(orgId, targetIds);

            var outlets = await locationService.Select(new LocationSelectReq { orgId = orgId });
            var outletById = new Dictionary<long, Location>();
            foreach (var loc in outlets)
            {
                var id = loc.locationId > 0 ? loc.locationId : loc.id;
                if (id > 0) outletById[id] = loc;
                if (loc.id > 0) outletById[loc.id] = loc;
            }

            foreach (var targetId in targetIds)
            {
                if (!outletById.ContainsKey(targetId) || outletById[targetId].orgId != orgId)
                    throw new AppException(AppException.ErrorCodes.BadRequest, "One or more target outlets are not in this organisation.");
            }

            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await db.BeginTransaction();
            try
            {
                var result = copyInventory
                    ? await ApplyInventoryTransaction(db, orgId, itemIds, targetIds, outletById)
                    : await ApplyServicesTransaction(db, orgId, itemIds, targetIds, outletById);
                await db.CommitTransaction();
                return result;
            }
            catch
            {
                await db.RollbackTransaction();
                throw;
            }
        }

        private async Task<ApplyToOutletsRes> ApplyServicesTransaction(
            IDb db,
            long orgId,
            List<long> itemIds,
            List<long> targetIds,
            Dictionary<long, Location> outletById)
        {
            var all = await serviceService.SelectTransaction(db, new ServiceSelectReq { orgId = orgId });
            var sources = itemIds
                .Select(id => all.FirstOrDefault(row => row.id == id))
                .Where(row => row != null)
                .Cast<Service>()
                .ToList();
            if (sources.Count != itemIds.Count)
                throw new AppException(AppException.ErrorCodes.BadRequest, "One or more services were not found in this organisation.");
            if (sources.Any(row => row.orgId != orgId))
                throw new AppException(AppException.ErrorCodes.BadRequest, "Services must belong to this organisation.");

            var res = new ApplyToOutletsRes();
            foreach (var targetId in targetIds)
            {
                var outlet = outletById[targetId];
                var destId = outlet.locationId > 0 ? outlet.locationId : outlet.id;
                var existing = all.Where(row => row.locationId == destId || row.locationId == outlet.id).Select(row => row.name);
                var (create, skip) = OutletCatalogApply.SplitByName(sources, row => row.name, existing);
                var summary = new ApplyOutletSummary
                {
                    locationId = destId,
                    name = outlet.name ?? "",
                    skipped = skip.Count,
                    skippedNames = skip.Select(row => row.name).ToList(),
                };
                foreach (var source in create)
                {
                    var copy = CloneService(source, orgId, destId, outlet.name ?? "");
                    await serviceService.InsertTransaction(db, copy);
                    all.Add(copy);
                    summary.created++;
                    summary.createdNames.Add(copy.name);
                }
                res.outlets.Add(summary);
                res.created += summary.created;
                res.skipped += summary.skipped;
            }
            return res;
        }

        private async Task<ApplyToOutletsRes> ApplyInventoryTransaction(
            IDb db,
            long orgId,
            List<long> itemIds,
            List<long> targetIds,
            Dictionary<long, Location> outletById)
        {
            var all = await inventoryService.SelectTransaction(db, new InventorySelectReq { orgId = orgId });
            var sources = itemIds
                .Select(id => all.FirstOrDefault(row => row.id == id))
                .Where(row => row != null)
                .Cast<Inventory>()
                .ToList();
            if (sources.Count != itemIds.Count)
                throw new AppException(AppException.ErrorCodes.BadRequest, "One or more products were not found in this organisation.");
            if (sources.Any(row => row.orgId != orgId))
                throw new AppException(AppException.ErrorCodes.BadRequest, "Products must belong to this organisation.");

            var res = new ApplyToOutletsRes();
            foreach (var targetId in targetIds)
            {
                var outlet = outletById[targetId];
                var destId = outlet.locationId > 0 ? outlet.locationId : outlet.id;
                var existing = all.Where(row => row.locationId == destId || row.locationId == outlet.id).Select(row => row.name);
                var (create, skip) = OutletCatalogApply.SplitByName(sources, row => row.name, existing);
                var summary = new ApplyOutletSummary
                {
                    locationId = destId,
                    name = outlet.name ?? "",
                    skipped = skip.Count,
                    skippedNames = skip.Select(row => row.name).ToList(),
                };
                foreach (var source in create)
                {
                    var copy = CloneInventory(source, orgId, destId, outlet.name ?? "");
                    await inventoryService.InsertTransaction(db, copy);
                    all.Add(copy);
                    summary.created++;
                    summary.createdNames.Add(copy.name);
                }
                res.outlets.Add(summary);
                res.created += summary.created;
                res.skipped += summary.skipped;
            }
            return res;
        }

        private async Task EnsureCallerMayTarget(long orgId, List<long> targetIds)
        {
            var current = httpContextAccessor.HttpContext.GetCurrentUser();
            if (!current.IsAuthenticated)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Sign in to apply catalogue items.");
            if (current.IsSuperAdmin)
                return;
            if (current.OrgId > 0 && current.OrgId != orgId)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Cannot apply items to another organisation.");

            var users = await userService.Select(new UserSelectReq { id = current.UserId, orgId = current.OrgId > 0 ? current.OrgId : orgId });
            var account = users.FirstOrDefault();
            var role = ScreenAccess.NormalizeCode(account?.role ?? current.Role);
            var assigned = account?.locationId ?? 0;
            var ownerOrAdmin = role == "ADMIN" || role == "SUPER_ADMIN";
            if (ownerOrAdmin || assigned <= 0)
                return;

            if (targetIds.Any(id => id != assigned))
                throw new AppException(AppException.ErrorCodes.BadRequest, "You can only apply items to your assigned outlet.");
        }

        private static Service CloneService(Service source, long orgId, long locationId, string outlet) => new()
        {
            orgId = orgId,
            locationId = locationId,
            name = source.name ?? "",
            category = source.category ?? "",
            duration = source.duration,
            price = source.price,
            gstRate = source.gstRate,
            commission = source.commission,
            outlet = outlet,
            active = string.IsNullOrWhiteSpace(source.active) ? "Yes" : source.active,
            type = source.type ?? "",
            comboItems = source.comboItems ?? "",
            productNeeds = source.productNeeds ?? "",
            imageId = source.imageId ?? "",
        };

        /// <summary>Copies catalogue fields. Stock starts at 0, matching the previous single-outlet import.</summary>
        private static Inventory CloneInventory(Inventory source, long orgId, long locationId, string outlet) => new()
        {
            orgId = orgId,
            locationId = locationId,
            name = source.name ?? "",
            category = source.category ?? "",
            brand = source.brand ?? "",
            outlet = outlet,
            stock = 0,
            reorderLevel = source.reorderLevel,
            unitCost = source.unitCost,
            sellPrice = source.sellPrice,
            batch = source.batch ?? "",
            expiry = source.expiry,
            vendorId = source.vendorId,
        };
    }
}
