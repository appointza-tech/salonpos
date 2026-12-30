using Krios.Models.Krios;
using Krios.Utils;
using System.Globalization;
using System.Text.RegularExpressions;

namespace Krios.Services.Krios
{
    /// <summary>
    /// Per-outlet invoice numbering. An outlet (franchises row) may set invoicePrefix to the last invoice
    /// number used, e.g. ABC123; its new invoices count up from there (ABC124, ABC125) and never reset.
    /// Outlets without a prefix keep the legacy display number (INV-{id}).
    /// </summary>
    public static class InvoiceNumbering
    {
        /// <summary>GST invoice numbers are at most 16 characters.</summary>
        public const int MaxInvoiceNoLength = 16;
        public const int MaxPrefixLength = MaxInvoiceNoLength;

        /// <summary>
        /// Fixed value stored in invoiceSeries.fy for the running series. This keeps one counter per
        /// (orgId, text part), separate from the old yearly series, without requiring any schema change.
        /// </summary>
        public const string RunningSeries = "RUNNING";

        private static bool schemaReady;
        private static readonly Regex PrefixPattern = new(@"\A[A-Z0-9/-]{1,16}\z", RegexOptions.Compiled);

        /// <summary>Uppercases and trims. Empty stays empty (no prefix).</summary>
        public static string NormalizePrefix(string? raw) => (raw ?? "").Trim().ToUpperInvariant();

        public static bool IsValidPrefix(string? raw)
        {
            var p = NormalizePrefix(raw);
            if (p.Length == 0) return true;
            if (!PrefixPattern.IsMatch(p)) return false;
            var parsed = Parse(p);
            return parsed.last < int.MaxValue && Build(p, parsed.last + 1).Length <= MaxInvoiceNoLength;
        }

        /// <summary>Splits ABC009 into ("ABC", 9, 3). Without trailing digits: ("AI", 0, 4).</summary>
        public static (string text, long last, int width) Parse(string? prefix)
        {
            var p = NormalizePrefix(prefix);
            var start = p.Length;
            while (start > 0 && p[start - 1] >= '0' && p[start - 1] <= '9') start--;
            var text = p.Substring(0, start);
            var digits = p.Substring(start);
            if (digits.Length == 0) return (text, 0, 4);
            var last = long.TryParse(digits, NumberStyles.None, CultureInfo.InvariantCulture, out var n) ? n : long.MaxValue;
            return (text, last, digits.Length);
        }

        /// <summary>Next number after the higher of the configured last-used value and the last issued value.</summary>
        public static long NextNumber(string prefix, long lastIssued = 0) => Math.Max(Parse(prefix).last, lastIssued) + 1;

        /// <summary>Formats the number, keeping the configured zero-padding width.</summary>
        public static string Build(string prefix, long seq)
        {
            var parsed = Parse(prefix);
            return parsed.text + seq.ToString(CultureInfo.InvariantCulture).PadLeft(parsed.width, '0');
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

        /// <summary>Atomically takes the next running number for (org, text part).</summary>
        public static async Task<long> NextSeq(IDb db, long orgId, string prefix)
        {
            var parsed = Parse(prefix);
            var cmd = db.GetCommand(@"
                INSERT INTO ""invoiceSeries"" (""orgId"", prefix, fy, ""lastSeq"")
                VALUES (@orgId, @prefix, @fy, @first)
                ON CONFLICT (""orgId"", prefix, fy)
                DO UPDATE SET ""lastSeq"" = GREATEST(""invoiceSeries"".""lastSeq"" + 1, EXCLUDED.""lastSeq"")
                RETURNING ""lastSeq"";");
            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = orgId;
            db.AddParameter(cmd, "prefix", DbTypes.Types.String).Value = parsed.text;
            db.AddParameter(cmd, "fy", DbTypes.Types.String).Value = RunningSeries;
            db.AddParameter(cmd, "first", DbTypes.Types.Integer).Value = checked((int)NextNumber(prefix));
            using var reader = await db.Execute(cmd);
            if (await reader.ReadAsync())
                return Convert.ToInt64(reader.GetValue(0));
            throw new InvalidOperationException("Could not allocate invoice number");
        }

        /// <summary>
        /// Sets entity.invoiceNo for a new invoice. Must run inside the same transaction as the insert.
        /// Configured outlet: running number after the last used value. Otherwise legacy INV-{id} is stored after the insert.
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
            while (true)
            {
                var seq = await NextSeq(db, entity.orgId, prefix);
                var number = Build(prefix, seq);
                if (number.Length > MaxInvoiceNoLength || seq >= int.MaxValue)
                    throw new InvalidOperationException("The outlet's invoice number has reached its limit. Set a different last invoice number on the outlet.");
                if (!await NumberExists(db, entity.orgId, number))
                {
                    entity.invoiceNo = number;
                    return;
                }
            }
        }

        /// <summary>True when this organisation already issued the number under the old or the new format.</summary>
        private static async Task<bool> NumberExists(IDb db, long orgId, string number)
        {
            var cmd = db.GetCommand(@"
                SELECT 1 FROM invoices
                WHERE ""orgId"" = @orgId
                  AND (""invoiceNo"" = @number
                       OR (COALESCE(""invoiceNo"", '') = '' AND 'INV-' || id::text = @number))
                LIMIT 1");
            db.AddParameter(cmd, "orgId", DbTypes.Types.Long).Value = orgId;
            db.AddParameter(cmd, "number", DbTypes.Types.String).Value = number;
            using var reader = await db.Execute(cmd);
            return await reader.ReadAsync();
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
