using Krios.Models.Krios;
using Krios.Utils;
using System.Data.Common;

namespace Krios.Services.Krios
{
    public class LocationService
    {
        private readonly IDbProvider dbprovider;
        private readonly IQueryBuilderProvider querybuilderprovider;
        private readonly RequestState requeststate;
        private static bool statePincodeReady;
        private static bool googleColumnsReady;

        public LocationService(
            IDbProvider dbprovider,
            IQueryBuilderProvider querybuilderprovider,
            RequestState requeststate)
        {
            this.dbprovider = dbprovider;
            this.querybuilderprovider = querybuilderprovider;
            this.requeststate = requeststate;
        }

        public async Task<List<Location>> Select(LocationSelectReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            return await SelectTransaction(db, req);
        }

        public async Task<List<Location>> SelectTransaction(IDb db, LocationSelectReq req)
        {
            await EnsureStatePincodeColumns(db);
            await EnsureGoogleColumns(db);
            const string query = @"
                SELECT id, ""orgId"", ""locationId"", name, code, city, state, pincode, address, phone, email, timezone, status, lat, lng, ""placeId"", ""googlePlaceId"", ""googleReviewLink"", ""googleRating"", ""googleReviewCount"", ""googleSyncedAt"", ""googleMapsUrl"", ""googleSyncSource"", createdby, createdon, updatedby, updatedon
                FROM locations
            ";

            var qb = querybuilderprovider.GetQueryBuilder(query);

            if (req.id > 0)
                qb.AddParameter("id", "=", "id", req.id, DbTypes.Types.Long);
            if (req.orgId > 0)
                qb.AddParameter(@"""orgId""", "=", "orgId", req.orgId, DbTypes.Types.Long);
            if (req.locationId > 0)
                qb.AddParameter(@"""locationId""", "=", "locationId", req.locationId, DbTypes.Types.Long);

            if (!string.IsNullOrWhiteSpace(req.status))
                qb.AddParameter("status", "=", "status", req.status, DbTypes.Types.String);
            else
                qb.AddParameter("status", "<>", "status", "Inactive", DbTypes.Types.String);
            if (!string.IsNullOrWhiteSpace(req.search))
                qb.AddParameter("name", "ILIKE", "search", "%" + req.search + "%", DbTypes.Types.String);
            qb.AddOrderBy(QueryBuilder.Order.ASC, "id");
            var command = qb.GetCommand(db);

            var result = new List<Location>();
            using DbDataReader reader = await db.Execute(command);
            while (await reader.ReadAsync())
                result.Add(Map(reader));

            return result;
        }

        public async Task<Location> Insert(Location entity)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await InsertTransaction(db, entity);
            return entity;
        }

        public async Task InsertTransaction(IDb db, Location entity)
        {
            await EnsureStatePincodeColumns(db);
            await EnsureGoogleColumns(db);
            SyncPlaceIds(entity);
            const string query = @"
                INSERT INTO locations (
                    ""orgId"", ""locationId"", name, code, city, state, pincode, address, phone, email, timezone, status, lat, lng, ""placeId"", ""googlePlaceId"", ""googleReviewLink"", ""googleRating"", ""googleReviewCount"", ""googleSyncedAt"", ""googleMapsUrl"", ""googleSyncSource"", createdby, createdon, updatedby, updatedon
                )
                VALUES (
                    @orgId, @locationId, @name, @code, @city, @state, @pincode, @address, @phone, @email, @timezone, @status, @lat, @lng, @placeId, @googlePlaceId, @googleReviewLink, @googleRating, @googleReviewCount, @googleSyncedAt, @googleMapsUrl, @googleSyncSource, @createdby, @createdon, @updatedby, @updatedon
                )
                RETURNING id;
            ";

            var today = DateTime.UtcNow.Date;
            var actor = requeststate.usercontext.id > 0 ? requeststate.usercontext.id.ToString() : "system";
            entity.status = string.IsNullOrWhiteSpace(entity.status) ? "Active" : entity.status;
            if (entity.createdon == null) entity.createdon = today;
            if (entity.updatedon == null) entity.updatedon = today;
            if (string.IsNullOrWhiteSpace(entity.createdby)) entity.createdby = actor;
            if (string.IsNullOrWhiteSpace(entity.updatedby)) entity.updatedby = actor;

            var cmd = db.GetCommand(query);
            Bind(cmd, db, entity, includeId: false);

            using (var reader = await db.Execute(cmd))
            {
                if (await reader.ReadAsync())
                    entity.id = Convert.ToInt64(reader["id"]);
            }

            if (entity.id > 0 && entity.locationId <= 0)
            {
                entity.locationId = entity.id;
                var sync = db.GetCommand(@"UPDATE locations SET ""locationId"" = @locationId WHERE id = @id");
                db.AddParameter(sync, "locationId", DbTypes.Types.Long).Value = entity.locationId;
                db.AddParameter(sync, "id", DbTypes.Types.Long).Value = entity.id;
                await db.ExecuteNonQuery(sync);
            }
        }

        public async Task<Location> Update(Location entity)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await UpdateTransaction(db, entity);
            return entity;
        }

        public async Task<bool> UpdateTransaction(IDb db, Location entity)
        {
            await EnsureStatePincodeColumns(db);
            await EnsureGoogleColumns(db);
            SyncPlaceIds(entity);
            const string query = @"
                UPDATE locations SET
                    ""orgId"" = @orgId,
                    ""locationId"" = @locationId,
                    name = @name,
                    code = @code,
                    city = @city,
                    state = @state,
                    pincode = @pincode,
                    address = @address,
                    phone = @phone,
                    email = @email,
                    timezone = @timezone,
                    status = @status,
                    lat = @lat,
                    lng = @lng,
                    ""placeId"" = @placeId,
                    ""googlePlaceId"" = @googlePlaceId,
                    ""googleReviewLink"" = @googleReviewLink,
                    ""googleRating"" = @googleRating,
                    ""googleReviewCount"" = @googleReviewCount,
                    ""googleSyncedAt"" = @googleSyncedAt,
                    ""googleMapsUrl"" = @googleMapsUrl,
                    ""googleSyncSource"" = @googleSyncSource,
                    createdby = @createdby,
                    createdon = @createdon,
                    updatedby = @updatedby,
                    updatedon = @updatedon
                WHERE id = @id
            ";

            
            entity.updatedon = DateTime.UtcNow.Date;
            entity.updatedby = requeststate.usercontext.id > 0 ? requeststate.usercontext.id.ToString() : entity.updatedby;
            var cmd = db.GetCommand(query);
            Bind(cmd, db, entity, includeId: true);
            return await db.ExecuteNonQuery(cmd) > 0;
        }

        public async Task<bool> Delete(LocationDeleteReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            return await DeleteTransaction(db, req);
        }

        public async Task<bool> DeleteTransaction(IDb db, LocationDeleteReq req)
        {
            const string query = @"
                UPDATE locations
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

        private static Location Map(DbDataReader reader)
        {
            return new Location
            {
                id = ReadLong(reader, "id"),
                orgId = ReadLong(reader, "orgId"),
                locationId = ReadLong(reader, "locationId"),
                name = reader["name"]?.ToString() ?? "",
                code = reader["code"]?.ToString() ?? "",
                city = reader["city"]?.ToString() ?? "",
                state = ReadString(reader, "state"),
                pincode = ReadString(reader, "pincode"),
                address = reader["address"]?.ToString() ?? "",
                phone = reader["phone"]?.ToString() ?? "",
                email = reader["email"]?.ToString() ?? "",
                timezone = reader["timezone"]?.ToString() ?? "",
                status = reader["status"]?.ToString() ?? "",
                lat = ReadDecimal(reader, "lat"),
                lng = ReadDecimal(reader, "lng"),
                placeId = FirstPlaceId(reader["placeId"]?.ToString(), ReadString(reader, "googlePlaceId")),
                googlePlaceId = FirstPlaceId(ReadString(reader, "googlePlaceId"), reader["placeId"]?.ToString()),
                googleReviewLink = ReadString(reader, "googleReviewLink"),
                googleRating = ReadLong(reader, "googleRating"),
                googleReviewCount = ReadLong(reader, "googleReviewCount"),
                googleSyncedAt = reader["googleSyncedAt"]?.ToString() ?? "",
                googleMapsUrl = reader["googleMapsUrl"]?.ToString() ?? "",
                googleSyncSource = reader["googleSyncSource"]?.ToString() ?? "",
                createdby = reader["createdby"]?.ToString() ?? "",
                createdon = ReadDate(reader, "createdon"),
                updatedby = reader["updatedby"]?.ToString() ?? "",
                updatedon = ReadDate(reader, "updatedon"),
            };
        }

        private static void Bind(DbCommand cmd, IDb db, Location entity, bool includeId)
        {
            if (includeId)
                db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = entity.id;
            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = entity.orgId;
            db.AddParameter(cmd, "locationId", DbTypes.Types.Long).Value = entity.locationId;
            db.AddParameter(cmd, "name", DbTypes.Types.String).Value = entity.name ?? "";
            db.AddParameter(cmd, "code", DbTypes.Types.String).Value = entity.code ?? "";
            db.AddParameter(cmd, "city", DbTypes.Types.String).Value = entity.city ?? "";
            db.AddParameter(cmd, "state", DbTypes.Types.String).Value = entity.state ?? "";
            db.AddParameter(cmd, "pincode", DbTypes.Types.String).Value = entity.pincode ?? "";
            db.AddParameter(cmd, "address", DbTypes.Types.String).Value = entity.address ?? "";
            db.AddParameter(cmd, "phone", DbTypes.Types.String).Value = entity.phone ?? "";
            db.AddParameter(cmd, "email", DbTypes.Types.String).Value = entity.email ?? "";
            db.AddParameter(cmd, "timezone", DbTypes.Types.String).Value = entity.timezone ?? "";
            db.AddParameter(cmd, "status", DbTypes.Types.String).Value = entity.status ?? "";
            db.AddParameter(cmd, "lat", DbTypes.Types.Decimal).Value = entity.lat;
            db.AddParameter(cmd, "lng", DbTypes.Types.Decimal).Value = entity.lng;
            db.AddParameter(cmd, "placeId", DbTypes.Types.String).Value = entity.placeId ?? "";
            db.AddParameter(cmd, "googlePlaceId", DbTypes.Types.String).Value = entity.googlePlaceId ?? "";
            db.AddParameter(cmd, "googleReviewLink", DbTypes.Types.String).Value = entity.googleReviewLink ?? "";
            db.AddParameter(cmd, "googleRating", DbTypes.Types.Long).Value = entity.googleRating;
            db.AddParameter(cmd, "googleReviewCount", DbTypes.Types.Long).Value = entity.googleReviewCount;
            db.AddParameter(cmd, "googleSyncedAt", DbTypes.Types.String).Value = entity.googleSyncedAt ?? "";
            db.AddParameter(cmd, "googleMapsUrl", DbTypes.Types.String).Value = entity.googleMapsUrl ?? "";
            db.AddParameter(cmd, "googleSyncSource", DbTypes.Types.String).Value = entity.googleSyncSource ?? "";
            db.AddParameter(cmd, "createdby", DbTypes.Types.String).Value = entity.createdby ?? "";
            db.AddParameter(cmd, "createdon", DbTypes.Types.Date).Value = entity.createdon ?? DateTime.UtcNow.Date;
            db.AddParameter(cmd, "updatedby", DbTypes.Types.String).Value = entity.updatedby ?? "";
            db.AddParameter(cmd, "updatedon", DbTypes.Types.Date).Value = entity.updatedon ?? DateTime.UtcNow.Date;
        }

        public static async Task EnsureStatePincodeColumns(IDb db)
        {
            if (statePincodeReady) return;
            var stateCmd = db.GetCommand(@"ALTER TABLE locations ADD COLUMN IF NOT EXISTS state TEXT;");
            await db.ExecuteNonQuery(stateCmd);
            var pinCmd = db.GetCommand(@"ALTER TABLE locations ADD COLUMN IF NOT EXISTS pincode TEXT;");
            await db.ExecuteNonQuery(pinCmd);
            statePincodeReady = true;
        }

        public static async Task EnsureGoogleColumns(IDb db)
        {
            if (googleColumnsReady) return;
            try
            {
                await db.ExecuteNonQuery(db.GetCommand(@"ALTER TABLE locations ADD COLUMN IF NOT EXISTS ""googlePlaceId"" TEXT;"));
                await db.ExecuteNonQuery(db.GetCommand(@"ALTER TABLE locations ADD COLUMN IF NOT EXISTS ""googleReviewLink"" TEXT;"));
                googleColumnsReady = true;
            }
            catch
            {
                // Column may already exist; Map uses a safe reader.
            }
        }

        private static string FirstPlaceId(string? primary, string? fallback)
        {
            var first = (primary ?? "").Trim();
            return first.Length > 0 ? first : (fallback ?? "").Trim();
        }

        private static void SyncPlaceIds(Location entity)
        {
            var google = (entity.googlePlaceId ?? "").Trim();
            var place = (entity.placeId ?? "").Trim();
            if (google.Length == 0) google = place;
            if (place.Length == 0) place = google;
            entity.googlePlaceId = google;
            entity.placeId = place;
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
