using Krios.Models.Krios;
using Krios.Utils;
using System.Text.RegularExpressions;

namespace Krios.Services.Krios
{
    /// <summary>
    /// Per-outlet invoice numbering. An outlet (franchises row) may set an invoicePrefix; its new invoices
    /// are numbered {PREFIX}/{FY}/{seq} (Indian financial year, IST), e.g. DZ/26-27/0001.
    /// Outlets without a prefix keep the legacy display number (INV-{id}).
    /// </summary>
    public static class InvoiceNumbering
    {
        /// <summary>GST invoice numbers are at most 16 characters: PREFIX + "/" + "26-27" + "/" + "0001".</summary>
        public const int MaxInvoiceNoLength = 16;
        public const int MaxPrefixLength = MaxInvoiceNoLength - 11;

        private static bool schemaReady;
        private static readonly Regex PrefixPattern = new("^[A-Z0-9/-]{1,10}$", RegexOptions.Compiled);

        /// <summary>Uppercases and trims. Empty stays empty (no prefix).</summary>
        public static string NormalizePrefix(string? raw) => (raw ?? "").Trim().ToUpperInvariant();

        public static bool IsValidPrefix(string? raw)
        {
            var p = NormalizePrefix(raw);
            if (p.Length == 0) return true;
            return PrefixPattern.IsMatch(p) && p.Length <= MaxPrefixLength;
        }

        /// <summary>Indian financial year label for a date, e.g. 2026-12-29 -> "26-27", 2027-03-31 -> "26-27", 2027-04-01 -> "27-28".</summary>
        public static string FinancialYear(DateTime istDate)
        {
            var start = istDate.Month >= 4 ? istDate.Year : istDate.Year - 1;
            return $"{start % 100:00}-{(start + 1) % 100:00}";
        }

        public static string Build(string prefix, string fy, long seq)
        {
            return $"{NormalizePrefix(prefix)}/{fy}/{seq.ToString().PadLeft(4, '0')}";
        }

        public static async Task EnsureSchema(IDb db)
        {
            if (schemaReady) return;
            await db.ExecuteNonQuery(db.GetCommand(@"ALTER TABLE franchises ADD COLUMN IF NOT EXISTS ""invoicePrefix"" VARCHAR(16);"));
            await db.ExecuteNonQuery(db.GetCommand(@"ALTER TABLE invoices ADD COLUMN IF NOT EXISTS ""invoiceNo"" VARCHAR(32);"));
            await db.ExecuteNonQuery(db.GetCommand(@"
                CREATE TABLE IF NOT EXISTS ""invoiceSeries"" (
                    id BIGSERIAL PRIMARY KEY,
                    ""orgId"" BIGINT NOT NULL,
                    prefix VARCHAR(16) NOT NULL,
                    fy VARCHAR(8) NOT NULL,
                    ""lastSeq"" INTEGER NOT NULL DEFAULT 0
                );"));
            await db.ExecuteNonQuery(db.GetCommand(
                @"CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_series_org_prefix_fy ON ""invoiceSeries"" (""orgId"", prefix, fy);"));
            schemaReady = true;
        }

        /// <summary>Prefix of the outlet for this org/location, or "" when none.</summary>
        public static async Task<string> ResolvePrefix(IDb db, long orgId, long locationId)
        {
            if (orgId <= 0) return "";
            var cmd = db.GetCommand(@"
                SELECT ""locationId"", ""invoicePrefix""
                FROM franchises
                WHERE ""orgId"" = @orgId AND COALESCE(status, '') <> 'Inactive'
                ORDER BY id");
            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = orgId;
            var rows = new List<(long loc, string prefix)>();
            using (var reader = await db.Execute(cmd))
            {
                while (await reader.ReadAsync())
                {
                    var loc = reader.IsDBNull(0) ? 0 : Convert.ToInt64(reader.GetValue(0));
                    var prefix = reader.IsDBNull(1) ? "" : reader.GetValue(1)?.ToString() ?? "";
                    rows.Add((loc, NormalizePrefix(prefix)));
                }
            }
            if (rows.Count == 0) return "";
            if (locationId > 0)
            {
                var match = rows.Where(r => r.loc == locationId).ToList();
                if (match.Count > 0) return IsValidPrefix(match[0].prefix) ? match[0].prefix : "";
            }
            // No outlet match: only fall back when the organisation has a single outlet.
            if (rows.Count == 1 && IsValidPrefix(rows[0].prefix)) return rows[0].prefix;
            return "";
        }

        /// <summary>Atomically takes the next sequence number for (org, prefix, fy).</summary>
        public static async Task<long> NextSeq(IDb db, long orgId, string prefix, string fy)
        {
            var cmd = db.GetCommand(@"
                INSERT INTO ""invoiceSeries"" (""orgId"", prefix, fy, ""lastSeq"")
                VALUES (@orgId, @prefix, @fy, 1)
                ON CONFLICT (""orgId"", prefix, fy)
                DO UPDATE SET ""lastSeq"" = ""invoiceSeries"".""lastSeq"" + 1
                RETURNING ""lastSeq"";");
            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = orgId;
            db.AddParameter(cmd, "prefix", DbTypes.Types.String).Value = prefix;
            db.AddParameter(cmd, "fy", DbTypes.Types.String).Value = fy;
            using var reader = await db.Execute(cmd);
            if (await reader.ReadAsync())
                return Convert.ToInt64(reader.GetValue(0));
            throw new InvalidOperationException("Could not allocate invoice number");
        }

        /// <summary>
        /// Sets entity.invoiceNo for a new invoice. Must run inside the same transaction as the insert.
        /// Prefixed outlet: PREFIX/FY/seq. Otherwise legacy INV-{id} is stored after the insert.
        /// </summary>
        public static async Task AssignBeforeInsert(IDb db, Invoice entity)
        {
            await EnsureSchema(db);
            var prefix = await ResolvePrefix(db, entity.orgId, entity.locationId);
            if (string.IsNullOrEmpty(prefix))
            {
                entity.invoiceNo = "";
                return;
            }
            var fy = FinancialYear(SalonClock.Now());
            var seq = await NextSeq(db, entity.orgId, prefix, fy);
            entity.invoiceNo = Build(prefix, fy, seq);
        }

        /// <summary>Stores INV-{id} for new invoices of outlets without a prefix (same number as shown before).</summary>
        public static async Task StoreLegacyNumber(IDb db, Invoice entity)
        {
            if (!string.IsNullOrEmpty(entity.invoiceNo) || entity.id <= 0) return;
            entity.invoiceNo = $"INV-{entity.id}";
            var cmd = db.GetCommand(@"UPDATE invoices SET ""invoiceNo"" = @invoiceNo WHERE id = @id");
            db.AddParameter(cmd, "invoiceNo", DbTypes.Types.String).Value = entity.invoiceNo;
            db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = entity.id;
            await db.ExecuteNonQuery(cmd);
        }
    }
}
