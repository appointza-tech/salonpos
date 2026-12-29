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

        private static readonly object schemaLock = new();

        /// <summary>True when franchises."invoicePrefix" can be read. False only if the column is missing and could not be added.</summary>
        public static bool FranchisePrefixColumnAvailable { get; private set; } = true;

        /// <summary>True when invoices."invoiceNo" can be read. False only if the column is missing and could not be added.</summary>
        public static bool InvoiceNoColumnAvailable { get; private set; } = true;

        /// <summary>True when "invoiceSeries" and its unique index exist, so prefixed numbers can be allocated.</summary>
        public static bool SeriesAvailable { get; private set; } = true;

        /// <summary>
        /// Makes sure the invoice-numbering schema exists. Never throws: a database user without DDL rights
        /// (for example one that does not own "invoiceSeries") must not break outlet or invoice reads.
        /// Catalog checks run first, so no DDL is attempted when everything already exists.
        /// The ready flag is set only after every step succeeded.
        /// </summary>
        public static async Task EnsureSchema(IDb db)
        {
            if (schemaReady) return;
            var allOk = true;
            try
            {
                var prefixOk = await ColumnExists(db, "franchises", "invoicePrefix");
                if (!prefixOk)
                {
                    await TryDdl(db, @"ALTER TABLE franchises ADD COLUMN IF NOT EXISTS ""invoicePrefix"" VARCHAR(16);", "add franchises.invoicePrefix");
                    prefixOk = await ColumnExists(db, "franchises", "invoicePrefix");
                }
                FranchisePrefixColumnAvailable = prefixOk;
                allOk &= prefixOk;

                var noOk = await ColumnExists(db, "invoices", "invoiceNo");
                if (!noOk)
                {
                    await TryDdl(db, @"ALTER TABLE invoices ADD COLUMN IF NOT EXISTS ""invoiceNo"" VARCHAR(32);", "add invoices.invoiceNo");
                    noOk = await ColumnExists(db, "invoices", "invoiceNo");
                }
                InvoiceNoColumnAvailable = noOk;
                allOk &= noOk;

                var seriesOk = await TableExists(db, "invoiceSeries");
                if (!seriesOk)
                {
                    await TryDdl(db, @"
                CREATE TABLE IF NOT EXISTS ""invoiceSeries"" (
                    id BIGSERIAL PRIMARY KEY,
                    ""orgId"" BIGINT NOT NULL,
                    prefix VARCHAR(16) NOT NULL,
                    fy VARCHAR(8) NOT NULL,
                    ""lastSeq"" INTEGER NOT NULL DEFAULT 0
                );", "create invoiceSeries");
                    seriesOk = await TableExists(db, "invoiceSeries");
                    allOk &= seriesOk;
                }

                if (seriesOk && !await IndexExists(db, "uq_invoice_series_org_prefix_fy"))
                {
                    await TryDdl(db,
                        @"CREATE UNIQUE INDEX IF NOT EXISTS uq_invoice_series_org_prefix_fy ON ""invoiceSeries"" (""orgId"", prefix, fy);",
                        "create invoiceSeries unique index");
                }
                SeriesAvailable = seriesOk && await IndexExists(db, "uq_invoice_series_org_prefix_fy");
                allOk &= SeriesAvailable;
            }
            catch (Exception ex)
            {
                allOk = false;
                Log("schema check failed: " + ex.Message);
            }

            if (allOk)
            {
                lock (schemaLock) schemaReady = true;
            }
        }

        /// <summary>True when the exception (or an inner one) is PostgreSQL undefined_column (42703).</summary>
        public static bool IsUndefinedColumn(Exception? ex)
        {
            for (var e = ex; e != null; e = e.InnerException)
            {
                if (e is Npgsql.PostgresException pg && pg.SqlState == "42703") return true;
                if (e.Message.Contains("42703", StringComparison.Ordinal)) return true;
            }
            return false;
        }

        private static async Task<bool> ColumnExists(IDb db, string table, string column)
        {
            var cmd = db.GetCommand(@"
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = ANY (current_schemas(false)) AND table_name = @t AND column_name = @c
                LIMIT 1");
            db.AddParameter(cmd, "t", DbTypes.Types.String).Value = table;
            db.AddParameter(cmd, "c", DbTypes.Types.String).Value = column;
            using var reader = await db.Execute(cmd);
            return await reader.ReadAsync();
        }

        private static async Task<bool> TableExists(IDb db, string table)
        {
            var cmd = db.GetCommand(@"
                SELECT 1 FROM information_schema.tables
                WHERE table_schema = ANY (current_schemas(false)) AND table_name = @t
                LIMIT 1");
            db.AddParameter(cmd, "t", DbTypes.Types.String).Value = table;
            using var reader = await db.Execute(cmd);
            return await reader.ReadAsync();
        }

        private static async Task<bool> IndexExists(IDb db, string index)
        {
            var cmd = db.GetCommand(@"
                SELECT 1 FROM pg_indexes
                WHERE schemaname = ANY (current_schemas(false)) AND indexname = @i
                LIMIT 1");
            db.AddParameter(cmd, "i", DbTypes.Types.String).Value = index;
            using var reader = await db.Execute(cmd);
            return await reader.ReadAsync();
        }

        /// <summary>Runs one DDL statement. Failures are logged, and rolled back to a savepoint when inside a transaction.</summary>
        private static async Task TryDdl(IDb db, string sql, string what)
        {
            var probe = db.GetCommand("SELECT 1");
            var inTx = probe.Transaction != null;
            const string sp = "krios_invoice_numbering_ddl";
            if (inTx)
            {
                try { await db.ExecuteNonQuery(db.GetCommand("SAVEPOINT " + sp)); }
                catch { inTx = false; }
            }
            try
            {
                await db.ExecuteNonQuery(db.GetCommand(sql));
                if (inTx) await db.ExecuteNonQuery(db.GetCommand("RELEASE SAVEPOINT " + sp));
            }
            catch (Exception ex)
            {
                Log(what + " failed: " + ex.Message);
                if (inTx)
                {
                    try { await db.ExecuteNonQuery(db.GetCommand("ROLLBACK TO SAVEPOINT " + sp)); }
                    catch (Exception rb) { Log("rollback to savepoint failed: " + rb.Message); }
                }
            }
        }

        private static void Log(string message)
        {
            Console.Error.WriteLine("[InvoiceNumbering] " + message);
        }

        /// <summary>Prefix of the outlet for this org/location, or "" when none.</summary>
        public static async Task<string> ResolvePrefix(IDb db, long orgId, long locationId)
        {
            if (orgId <= 0) return "";
            if (!FranchisePrefixColumnAvailable) return "";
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
            if (string.IsNullOrEmpty(prefix) || !InvoiceNoColumnAvailable || !SeriesAvailable)
            {
                // No prefix, or the numbering schema is unavailable: keep the legacy INV-{id} number.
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
            if (!InvoiceNoColumnAvailable) return;
            var cmd = db.GetCommand(@"UPDATE invoices SET ""invoiceNo"" = @invoiceNo WHERE id = @id");
            db.AddParameter(cmd, "invoiceNo", DbTypes.Types.String).Value = entity.invoiceNo;
            db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = entity.id;
            await db.ExecuteNonQuery(cmd);
        }
    }
}
