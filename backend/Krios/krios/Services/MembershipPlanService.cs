using Krios.Models.Krios;
using Krios.Utils;
using System.Data.Common;

namespace Krios.Services.Krios
{
    public class MembershipPlanService
    {
        private readonly IDbProvider dbprovider;
        private readonly IQueryBuilderProvider querybuilderprovider;
        private readonly RequestState requeststate;

        public MembershipPlanService(
            IDbProvider dbprovider,
            IQueryBuilderProvider querybuilderprovider,
            RequestState requeststate)
        {
            this.dbprovider = dbprovider;
            this.querybuilderprovider = querybuilderprovider;
            this.requeststate = requeststate;
        }

        public async Task<List<MembershipPlan>> Select(MembershipPlanSelectReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            return await SelectTransaction(db, req);
        }

        public async Task<List<MembershipPlan>> SelectTransaction(IDb db, MembershipPlanSelectReq req)
        {
            const string query = @"
                SELECT id, ""orgId"", ""locationId"", name, price, ""validityMonths"", benefits, ""includedMatch"", ""includedLimit"", ""extraDiscountMatch"", ""extraDiscountPct"", ""retailDiscountPct"", status, createdby, createdon, updatedby, updatedon
                FROM ""membershipPlans""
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

            var result = new List<MembershipPlan>();
            using DbDataReader reader = await db.Execute(command);
            while (await reader.ReadAsync())
                result.Add(Map(reader));

            return result;
        }

        public async Task<MembershipPlan> Insert(MembershipPlan entity)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await InsertTransaction(db, entity);
            return entity;
        }

        public async Task InsertTransaction(IDb db, MembershipPlan entity)
        {
            const string query = @"
                INSERT INTO ""membershipPlans"" (
                    ""orgId"", ""locationId"", name, price, ""validityMonths"", benefits, ""includedMatch"", ""includedLimit"", ""extraDiscountMatch"", ""extraDiscountPct"", ""retailDiscountPct"", status, createdby, createdon, updatedby, updatedon
                )
                VALUES (
                    @orgId, @locationId, @name, @price, @validityMonths, @benefits, @includedMatch, @includedLimit, @extraDiscountMatch, @extraDiscountPct, @retailDiscountPct, @status, @createdby, @createdon, @updatedby, @updatedon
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

            using var reader = await db.Execute(cmd);
            if (await reader.ReadAsync())
                entity.id = Convert.ToInt64(reader["id"]);
        }

        public async Task<MembershipPlan> Update(MembershipPlan entity)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await UpdateTransaction(db, entity);
            return entity;
        }

        public async Task<bool> UpdateTransaction(IDb db, MembershipPlan entity)
        {
            const string query = @"
                UPDATE ""membershipPlans"" SET
                    ""orgId"" = @orgId,
                    ""locationId"" = @locationId,
                    name = @name,
                    price = @price,
                    ""validityMonths"" = @validityMonths,
                    benefits = @benefits,
                    ""includedMatch"" = @includedMatch,
                    ""includedLimit"" = @includedLimit,
                    ""extraDiscountMatch"" = @extraDiscountMatch,
                    ""extraDiscountPct"" = @extraDiscountPct,
                    ""retailDiscountPct"" = @retailDiscountPct,
                    status = @status,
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

        public async Task<bool> Delete(MembershipPlanDeleteReq req)
        {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            return await DeleteTransaction(db, req);
        }

        public async Task<bool> DeleteTransaction(IDb db, MembershipPlanDeleteReq req)
        {
            const string query = @"
                UPDATE ""membershipPlans""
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

        private static MembershipPlan Map(DbDataReader reader)
        {
            return new MembershipPlan
            {
                id = ReadLong(reader, "id"),
                orgId = ReadLong(reader, "orgId"),
                locationId = ReadLong(reader, "locationId"),
                name = reader["name"]?.ToString() ?? "",
                price = ReadDecimal(reader, "price"),
                validityMonths = ReadLong(reader, "validityMonths"),
                benefits = reader["benefits"]?.ToString() ?? "",
                includedMatch = reader["includedMatch"]?.ToString() ?? "",
                includedLimit = ReadLong(reader, "includedLimit"),
                extraDiscountMatch = reader["extraDiscountMatch"]?.ToString() ?? "",
                extraDiscountPct = ReadDecimal(reader, "extraDiscountPct"),
                retailDiscountPct = ReadDecimal(reader, "retailDiscountPct"),
                status = reader["status"]?.ToString() ?? "",
                createdby = reader["createdby"]?.ToString() ?? "",
                createdon = ReadDate(reader, "createdon"),
                updatedby = reader["updatedby"]?.ToString() ?? "",
                updatedon = ReadDate(reader, "updatedon"),
            };
        }

        private static void Bind(DbCommand cmd, IDb db, MembershipPlan entity, bool includeId)
        {
            if (includeId)
                db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = entity.id;
            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = entity.orgId;
            db.AddParameter(cmd, "locationId", DbTypes.Types.Long).Value = entity.locationId;
            db.AddParameter(cmd, "name", DbTypes.Types.String).Value = entity.name ?? "";
            db.AddParameter(cmd, "price", DbTypes.Types.Decimal).Value = entity.price;
            db.AddParameter(cmd, "validityMonths", DbTypes.Types.Long).Value = entity.validityMonths;
            db.AddParameter(cmd, "benefits", DbTypes.Types.String).Value = entity.benefits ?? "";
            db.AddParameter(cmd, "includedMatch", DbTypes.Types.String).Value = entity.includedMatch ?? "";
            db.AddParameter(cmd, "includedLimit", DbTypes.Types.Long).Value = entity.includedLimit;
            db.AddParameter(cmd, "extraDiscountMatch", DbTypes.Types.String).Value = entity.extraDiscountMatch ?? "";
            db.AddParameter(cmd, "extraDiscountPct", DbTypes.Types.Decimal).Value = entity.extraDiscountPct;
            db.AddParameter(cmd, "retailDiscountPct", DbTypes.Types.Decimal).Value = entity.retailDiscountPct;
            db.AddParameter(cmd, "status", DbTypes.Types.String).Value = entity.status ?? "";
            db.AddParameter(cmd, "createdby", DbTypes.Types.String).Value = entity.createdby ?? "";
            db.AddParameter(cmd, "createdon", DbTypes.Types.Date).Value = entity.createdon ?? DateTime.UtcNow.Date;
            db.AddParameter(cmd, "updatedby", DbTypes.Types.String).Value = entity.updatedby ?? "";
            db.AddParameter(cmd, "updatedon", DbTypes.Types.Date).Value = entity.updatedon ?? DateTime.UtcNow.Date;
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
