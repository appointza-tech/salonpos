using System.Security.Cryptography;
using System.Text;
using Krios.Utils;

namespace Krios.Services.Krios
{
    public class RefreshTokenService
    {
        private readonly IDbProvider dbprovider;
        private static bool tableReady;

        private readonly ILogger<RefreshTokenService> logger;

        public RefreshTokenService(IDbProvider dbprovider, ILogger<RefreshTokenService> logger)
        {
            this.dbprovider = dbprovider;
            this.logger = logger;
        }

        public async Task PersistAsync(long userId, string refreshToken, DateTime expiresAt)
        {
            if (userId <= 0 || string.IsNullOrWhiteSpace(refreshToken))
                return;
            try
            {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await EnsureTable(db);
            var cmd = db.GetCommand(@"
                INSERT INTO ""refreshTokens"" (""userId"", ""tokenHash"", ""expiresAt"", createdon)
                VALUES (@userId, @tokenHash, @expiresAt, @createdon);
            ");
            db.AddParameter(cmd, "userId", DbTypes.Types.Long).Value = userId;
            db.AddParameter(cmd, "tokenHash", DbTypes.Types.String).Value = Hash(refreshToken);
            db.AddParameter(cmd, "expiresAt", DbTypes.Types.DateTime).Value = expiresAt;
            db.AddParameter(cmd, "createdon", DbTypes.Types.DateTime).Value = DateTime.UtcNow;
            await db.ExecuteNonQuery(cmd);
            }
            catch (Exception ex)
            {
                // Login must succeed even if the refresh token cannot be stored.
                logger.LogError(ex, "Could not store refresh token for user {UserId}", userId);
            }
        }

        public async Task<long> ConsumeAsync(string? refreshToken)
        {
            if (string.IsNullOrWhiteSpace(refreshToken))
                return 0;
            try
            {
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await EnsureTable(db);
            var hash = Hash(refreshToken);
            var cmd = db.GetCommand(@"
                SELECT id, ""userId"", ""expiresAt""
                FROM ""refreshTokens""
                WHERE ""tokenHash"" = @tokenHash
                ORDER BY id DESC
                LIMIT 1;
            ");
            db.AddParameter(cmd, "tokenHash", DbTypes.Types.String).Value = hash;
            long id = 0;
            long userId = 0;
            DateTime expires = DateTime.MinValue;
            using (var reader = await db.Execute(cmd))
            {
                if (!await reader.ReadAsync())
                    return 0;
                id = Convert.ToInt64(reader["id"]);
                userId = Convert.ToInt64(reader["userId"]);
                expires = Convert.ToDateTime(reader["expiresAt"]);
            }
            var del = db.GetCommand(@"DELETE FROM ""refreshTokens"" WHERE id = @id;");
            db.AddParameter(del, "id", DbTypes.Types.Long).Value = id;
            await db.ExecuteNonQuery(del);
            if (userId <= 0 || expires < DateTime.UtcNow.AddMinutes(-2))
                return 0;
            return userId;
            }
            catch (Exception ex)
            {
                // Treat an unreadable refresh token as expired; the caller can fall back to the access token.
                logger.LogError(ex, "Could not read refresh token");
                return 0;
            }
        }

        public async Task RevokeAllAsync(long userId)
        {
            if (userId <= 0) return;
            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            await EnsureTable(db);
            var cmd = db.GetCommand(@"DELETE FROM ""refreshTokens"" WHERE ""userId"" = @userId;");
            db.AddParameter(cmd, "userId", DbTypes.Types.Long).Value = userId;
            await db.ExecuteNonQuery(cmd);
        }

        private static async Task EnsureTable(IDb db)
        {
            if (tableReady) return;
            var cmd = db.GetCommand(@"
                CREATE TABLE IF NOT EXISTS ""refreshTokens"" (
                    id BIGSERIAL PRIMARY KEY,
                    ""userId"" BIGINT NOT NULL,
                    ""tokenHash"" TEXT NOT NULL,
                    ""expiresAt"" TIMESTAMPTZ NOT NULL,
                    createdon TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );
                CREATE INDEX IF NOT EXISTS idx_refresh_tokens_hash ON ""refreshTokens"" (""tokenHash"");
            ");
            await db.ExecuteNonQuery(cmd);
            tableReady = true;
        }

        private static string Hash(string token)
        {
            var bytes = SHA256.HashData(Encoding.UTF8.GetBytes(token.Trim()));
            return Convert.ToHexString(bytes);
        }
    }
}
