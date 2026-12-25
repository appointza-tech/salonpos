using Krios.Models.Krios;
using Krios.Utils;
using System.Data.Common;

namespace Krios.Services.Krios
{
    public class UserLoginService
    {
        private readonly IDbProvider dbprovider;
        private readonly CustomCryptography cryptography;
        private readonly JwtTokenService jwtTokenService;
        private readonly LoginRateLimiter loginRateLimiter;
        private readonly IHttpContextAccessor httpContextAccessor;
        private readonly RoleService roleService;
        private readonly RefreshTokenService refreshTokenService;
        private readonly LoginHistoryService loginHistoryService;

        public UserLoginService(
            IDbProvider dbprovider,
            CustomCryptography cryptography,
            JwtTokenService jwtTokenService,
            LoginRateLimiter loginRateLimiter,
            IHttpContextAccessor httpContextAccessor,
            RoleService roleService,
            RefreshTokenService refreshTokenService,
            LoginHistoryService loginHistoryService)
        {
            this.dbprovider = dbprovider;
            this.cryptography = cryptography;
            this.jwtTokenService = jwtTokenService;
            this.loginRateLimiter = loginRateLimiter;
            this.httpContextAccessor = httpContextAccessor;
            this.roleService = roleService;
            this.refreshTokenService = refreshTokenService;
            this.loginHistoryService = loginHistoryService;
        }

        public async Task<UserLoginRes> Login(UserLoginReq req)
        {
            var email = CredentialUtil.NormalizeEmail(req.email);
            var phone = PhoneUtil.Normalize(req.phone);
            if (string.IsNullOrWhiteSpace(req.password))
                throw new AppException(AppException.ErrorCodes.BadRequest, "Password is required.");
            if (string.IsNullOrWhiteSpace(email) && phone.Length < 10)
                throw new AppException(AppException.ErrorCodes.BadRequest, "Email or mobile number is required.");

            var ip = httpContextAccessor.HttpContext?.Connection.RemoteIpAddress?.ToString() ?? "unknown";
            var rateKey = !string.IsNullOrWhiteSpace(email) ? email : phone;
            loginRateLimiter.CheckAllowed(ip, rateKey);

            using IDb db = await dbprovider.GetDb();
            await db.Connect();

            User? user = null;
            if (!string.IsNullOrWhiteSpace(email))
                user = await GetUserByEmail(db, email);
            if (user == null && phone.Length >= 10)
                user = await FindOrganizationUserByPhone(db, phone);

            if (user == null)
            {
                loginRateLimiter.RecordFailure(ip, rateKey);
                await RecordLogin(null, rateKey, false, "Unknown account");
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "Invalid email or password.");
            }

            if (string.Equals(user.role, "CUSTOMER", StringComparison.OrdinalIgnoreCase))
            {
                loginRateLimiter.RecordFailure(ip, rateKey);
                await RecordLogin(user, rateKey, false, "Customer account");
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "Invalid email or password.");
            }

            if (!CredentialUtil.PasswordMatches(cryptography, user.passwordhash, req.password))
            {
                loginRateLimiter.RecordFailure(ip, rateKey);
                await RecordLogin(user, rateKey, false, "Wrong password");
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "Invalid email or password.");
            }

            loginRateLimiter.Clear(ip, rateKey);

            if (string.Equals(user.status, "Inactive", StringComparison.OrdinalIgnoreCase))
            {
                await RecordLogin(user, rateKey, false, "Inactive");
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "User is not active.");
            }

            var org = await GetOrganization(db, user.orgId);
            var firstLogin = string.IsNullOrWhiteSpace(user.lastLogin);
            if (!firstLogin)
                await TouchLastLogin(db, user.id);

            var resolvedOrgId = ResolveOrgId(user.orgId, org);
            await RecordLogin(user, rateKey, true, firstLogin ? "First login" : "Signed in", resolvedOrgId);
            return await ToLoginRes(user, org, resolvedOrgId, firstLogin);
        }

        public async Task<UserLoginRes> ChangePassword(UserChangePasswordReq req)
        {
            var email = CredentialUtil.NormalizeEmail(req.email);
            if (string.IsNullOrWhiteSpace(email) || string.IsNullOrWhiteSpace(req.currentPassword))
                throw new AppException(AppException.ErrorCodes.BadRequest, "Email and current password are required.");
            var newPassword = CredentialUtil.ValidateNewPassword(req.newPassword, 6, "New password must be at least 6 characters.");

            using IDb db = await dbprovider.GetDb();
            await db.Connect();

            var user = await GetUserByEmail(db, email);
            if (user == null)
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "Invalid email or password.");

            if (!CredentialUtil.PasswordMatches(cryptography, user.passwordhash, req.currentPassword))
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "Current password is incorrect.");

            var newHash = cryptography.CalculateSHA256Hash(newPassword);
            var cleanEmail = CredentialUtil.NormalizeEmail(user.email);
            var cleanName = user.name.Trim();
            await UpdateUserProfileRow(db, user.id, cleanEmail, cleanName, newHash);
            await TouchLastLogin(db, user.id);

            user.email = cleanEmail;
            user.name = cleanName;
            var org = await GetOrganization(db, user.orgId);
            var resolvedOrgId = ResolveOrgId(user.orgId, org);
            await RecordLogin(user, cleanEmail, true, "Password changed", resolvedOrgId, "PasswordChange");
            return await ToLoginRes(user, org, resolvedOrgId, mustChangePassword: false);
        }

        private Task RecordLogin(
            User? user,
            string identifier,
            bool success,
            string reason,
            long orgId = 0,
            string eventName = "Login")
        {
            return loginHistoryService.RecordAsync(new LoginHistoryWrite
            {
                orgId = orgId > 0 ? orgId : (user?.orgId ?? 0),
                locationId = user?.locationId ?? 0,
                userId = user?.id ?? 0,
                userName = user?.name?.Trim() ?? "",
                identifier = identifier,
                role = user?.role ?? "",
                outlet = user?.outlet ?? "",
                eventName = eventName,
                success = success,
                reason = reason,
            });
        }

        private async Task<UserLoginRes> ToLoginRes(User user, Organization? org, long resolvedOrgId, bool mustChangePassword)
        {
            var grants = new List<RoleGrant>();
            if (user.orgId > 0)
            {
                var roles = await roleService.Select(new RoleSelectReq { orgId = user.orgId });
                grants.AddRange(roles.Select(r => new RoleGrant
                {
                    Name = r.name ?? "",
                    Code = r.code ?? "",
                    View = r.view ?? "",
                    Edit = r.edit ?? "",
                    Status = r.status ?? "",
                }));
            }
            var resolved = ScreenAccess.ResolvePermissions(grants, user.role);
            var code = ScreenAccess.IsSuperAdminRole(user.role) || ScreenAccess.IsSuperAdminRole(resolved.roleCode)
                ? "SUPER_ADMIN"
                : (string.IsNullOrWhiteSpace(resolved.roleCode)
                    ? ScreenAccess.NormalizeCode(user.role)
                    : resolved.roleCode);
            var res = new UserLoginRes
            {
                userId = user.id,
                email = CredentialUtil.NormalizeEmail(user.email),
                name = user.name.Trim(),
                role = code,
                roleName = code == "SUPER_ADMIN" ? "Super Admin" : resolved.roleName,
                viewPaths = code == "SUPER_ADMIN" ? "all" : resolved.view,
                editPaths = code == "SUPER_ADMIN" ? "all" : resolved.edit,
                organizationId = resolvedOrgId,
                orgId = resolvedOrgId,
                locationId = user.locationId,
                organizationName = org?.name ?? "",
                organizationSlug = org?.slug ?? "",
                mustChangePassword = mustChangePassword,
                language = UserLanguageSchema.Normalize(user.language),
            };
            jwtTokenService.AttachToLogin(res);
            await refreshTokenService.PersistAsync(res.userId, res.refresh_token, DateTime.UtcNow.AddDays(365));
            return res;
        }

        public async Task<UserLoginRes> RefreshSession(AuthRefreshReq req)
        {
            var userId = await refreshTokenService.ConsumeAsync(req.refresh_token);
            if (userId <= 0 && jwtTokenService.TryValidate(req.access_token, out var current) && current.UserId > 0)
                userId = current.UserId;
            if (userId <= 0)
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "Session expired. Please sign in again.");

            using IDb db = await dbprovider.GetDb();
            await db.Connect();
            var user = await GetUserById(db, userId);
            if (user == null)
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "Session expired. Please sign in again.");
            if (string.Equals(user.status, "Inactive", StringComparison.OrdinalIgnoreCase))
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "User is not active.");

            if (string.Equals(user.role, "CUSTOMER", StringComparison.OrdinalIgnoreCase))
            {
                var customerRes = new UserLoginRes
                {
                    userId = user.id,
                    email = CredentialUtil.NormalizeEmail(user.email),
                    name = user.name.Trim(),
                    role = "CUSTOMER",
                    organizationId = 0,
                    orgId = 0,
                    locationId = 0,
                    language = UserLanguageSchema.Normalize(user.language),
                };
                jwtTokenService.AttachToLogin(customerRes);
                await refreshTokenService.PersistAsync(customerRes.userId, customerRes.refresh_token, DateTime.UtcNow.AddDays(365));
                return customerRes;
            }

            var org = await GetOrganization(db, user.orgId);
            var resolvedOrgId = ResolveOrgId(user.orgId, org);
            return await ToLoginRes(user, org, resolvedOrgId, mustChangePassword: false);
        }

        public async Task<UserLoginRes> UpdateProfile(UserProfileUpdateReq req)
        {
            if (req.userId <= 0)
                throw new AppException(AppException.ErrorCodes.BadRequest, "User id is required.");
            if (string.IsNullOrWhiteSpace(req.currentPassword))
                throw new AppException(AppException.ErrorCodes.BadRequest, "Current password is required.");

            using IDb db = await dbprovider.GetDb();
            await db.Connect();

            var user = await GetUserById(db, req.userId);
            if (user == null)
                throw new AppException(AppException.ErrorCodes.UserNotFound, "User not found.");

            if (!CredentialUtil.PasswordMatches(cryptography, user.passwordhash, req.currentPassword))
                throw new AppException(AppException.ErrorCodes.InvalidCredential, "Current password is incorrect.");

            string targetEmail = CredentialUtil.NormalizeEmail(user.email);
            if (!string.IsNullOrWhiteSpace(req.newEmail))
            {
                targetEmail = CredentialUtil.NormalizeEmail(req.newEmail);
                if (targetEmail.Length < 3 || targetEmail.IndexOf('@') < 1)
                    throw new AppException(AppException.ErrorCodes.BadRequest, "Enter a valid email address.");
                if (!targetEmail.Equals(CredentialUtil.NormalizeEmail(user.email), StringComparison.OrdinalIgnoreCase)
                    && await EmailTakenByAnotherUser(db, targetEmail, user.id))
                {
                    throw new AppException(AppException.ErrorCodes.BadRequest, "That email is already in use.");
                }
            }

            string targetPasswordHash = user.passwordhash;
            if (!string.IsNullOrWhiteSpace(req.newPassword))
            {
                var nextPassword = CredentialUtil.ValidateNewPassword(req.newPassword, 6, "New password must be at least 6 characters.");
                targetPasswordHash = cryptography.CalculateSHA256Hash(nextPassword);
            }

            string targetName = string.IsNullOrWhiteSpace(req.newName) ? user.name.Trim() : req.newName.Trim();
            await UpdateUserProfileRow(db, user.id, targetEmail, targetName, targetPasswordHash);
            if (!string.IsNullOrWhiteSpace(req.newPassword))
                await TouchLastLogin(db, user.id);

            var org = await GetOrganization(db, user.orgId);
            var resolvedOrgId = ResolveOrgId(user.orgId, org);
            user.email = targetEmail;
            user.name = targetName;
            return await ToLoginRes(user, org, resolvedOrgId, mustChangePassword: false);
        }

        private static async Task<User?> FindOrganizationUserByPhone(IDb db, string phone)
        {
            await UserLanguageSchema.EnsureColumn(db);
            const string byUserPhone = @"
                SELECT id, ""orgId"", ""locationId"", name, email, role, outlet,
                       permissions, ""lastLogin"", status, passwordhash, language,
                       createdby, createdon, updatedby, updatedon
                FROM users
                WHERE status <> 'Inactive'
                  AND role <> 'CUSTOMER'
                  AND RIGHT(regexp_replace(COALESCE(phone, ''), '\D', '', 'g'), 10) = @phone
                ORDER BY id
                LIMIT 1;
            ";
            var cmd = db.GetCommand(byUserPhone);
            db.AddParameter(cmd, "phone", DbTypes.Types.String).Value = phone;
            using var reader = await db.Execute(cmd);
            if (await reader.ReadAsync()) return MapUser(reader);

            const string byStaffPhone = @"
                SELECT u.id, u.""orgId"", u.""locationId"", u.name, u.email, u.role, u.outlet,
                       u.permissions, u.""lastLogin"", u.status, u.passwordhash, u.language,
                       u.createdby, u.createdon, u.updatedby, u.updatedon
                FROM staff s
                INNER JOIN users u ON lower(regexp_replace(COALESCE(u.email, ''), '\s+', '', 'g')) = lower(regexp_replace(COALESCE(s.email, ''), '\s+', '', 'g'))
                WHERE s.status <> 'Inactive'
                  AND u.status <> 'Inactive'
                  AND u.role <> 'CUSTOMER'
                  AND regexp_replace(COALESCE(s.email, ''), '\s+', '', 'g') <> ''
                  AND RIGHT(regexp_replace(COALESCE(s.phone, ''), '\D', '', 'g'), 10) = @phone
                ORDER BY u.id
                LIMIT 1;
            ";
            cmd = db.GetCommand(byStaffPhone);
            db.AddParameter(cmd, "phone", DbTypes.Types.String).Value = phone;
            using var staffReader = await db.Execute(cmd);
            return await staffReader.ReadAsync() ? MapUser(staffReader) : null;
        }

        private static async Task<User?> GetUserByEmail(IDb db, string email)
        {
            await UserLanguageSchema.EnsureColumn(db);
            const string query = @"
                SELECT id, ""orgId"", ""locationId"", name, email, role, outlet,
                       permissions, ""lastLogin"", status, passwordhash, language,
                       createdby, createdon, updatedby, updatedon
                FROM users
                WHERE lower(regexp_replace(COALESCE(email, ''), '\s+', '', 'g')) = lower(@email)
                  AND status <> 'Inactive'
                LIMIT 1;
            ";

            var cmd = db.GetCommand(query);
            db.AddParameter(cmd, "email", DbTypes.Types.String).Value = CredentialUtil.NormalizeEmail(email);

            using var reader = await db.Execute(cmd);
            return await reader.ReadAsync() ? MapUser(reader) : null;
        }

        private static async Task<User?> GetUserById(IDb db, long userId)
        {
            await UserLanguageSchema.EnsureColumn(db);
            const string query = @"
                SELECT id, ""orgId"", ""locationId"", name, email, role, outlet,
                       permissions, ""lastLogin"", status, passwordhash, language,
                       createdby, createdon, updatedby, updatedon
                FROM users
                WHERE id = @id
                  AND status <> 'Inactive'
                LIMIT 1;
            ";

            var cmd = db.GetCommand(query);
            db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = userId;

            using var reader = await db.Execute(cmd);
            return await reader.ReadAsync() ? MapUser(reader) : null;
        }

        private static async Task<bool> EmailTakenByAnotherUser(IDb db, string email, long excludeUserId)
        {
            const string query = @"
                SELECT id FROM users
                WHERE lower(regexp_replace(COALESCE(email, ''), '\s+', '', 'g')) = lower(@email)
                  AND id <> @exclude_id
                  AND status <> 'Inactive'
                LIMIT 1;
            ";
            var cmd = db.GetCommand(query);
            db.AddParameter(cmd, "email", DbTypes.Types.String).Value = CredentialUtil.NormalizeEmail(email);
            db.AddParameter(cmd, "exclude_id", DbTypes.Types.Long).Value = excludeUserId;

            using var reader = await db.Execute(cmd);
            return await reader.ReadAsync();
        }

        private static async Task UpdateUserProfileRow(IDb db, long userId, string email, string name, string passwordHash)
        {
            const string query = @"
                UPDATE users
                SET email = @email,
                    name = @name,
                    passwordhash = @passwordhash,
                    updatedby = @updatedby,
                    updatedon = @updatedon
                WHERE id = @id
                  AND status <> 'Inactive';
            ";
            var cmd = db.GetCommand(query);
            db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = userId;
            db.AddParameter(cmd, "email", DbTypes.Types.String).Value = email;
            db.AddParameter(cmd, "name", DbTypes.Types.String).Value = name ?? "";
            db.AddParameter(cmd, "passwordhash", DbTypes.Types.String).Value = passwordHash ?? "";
            db.AddParameter(cmd, "updatedby", DbTypes.Types.String).Value = userId.ToString();
            db.AddParameter(cmd, "updatedon", DbTypes.Types.Date).Value = DateTime.UtcNow.Date;
            await db.ExecuteNonQuery(cmd);
        }

        private static async Task TouchLastLogin(IDb db, long userId)
        {
            const string query = @"
                UPDATE users
                SET ""lastLogin"" = @lastLogin,
                    updatedon = @updatedon
                WHERE id = @id;
            ";
            var cmd = db.GetCommand(query);
            db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = userId;
            db.AddParameter(cmd, "lastLogin", DbTypes.Types.String).Value = DateTime.UtcNow.ToString("o");
            db.AddParameter(cmd, "updatedon", DbTypes.Types.Date).Value = DateTime.UtcNow.Date;
            await db.ExecuteNonQuery(cmd);
        }

        private static long ResolveOrgId(long userOrgId, Organization? org)
        {
            if (org != null)
            {
                if (org.orgId > 0) return org.orgId;
                if (org.id > 0) return org.id;
            }
            return userOrgId;
        }

        private static async Task<Organization?> GetOrganization(IDb db, long organizationId)
        {
            if (organizationId <= 0) return null;

            const string query = @"
                SELECT id, ""orgId"", ""locationId"", name, slug, domain, website,
                       ""businessType"", ""brandColor"", ""pointsPerRupee"", ""rupeesPerPoint"",
                       ""whatsappPhoneNumberId"", ""whatsappBusinessAccountId"", ""whatsappDisplayNumber"",
                       ""whatsappApiKey"", ""whatsappWebhookToken"", ""whatsappApiVersion"", ""whatsappConnected"",
                       status, createdby, createdon, updatedby, updatedon,
                       ""earnUnitRupees"", ""pointsPerUnit"", ""loyaltyMinSpend"",
                       ""rewardWheelWeights"", ""rewardScratchWeights"", ""rewardCustomerTierWeights"",
                       ""publicBookingShowPrizeWheel"", ""publicBookingShowScratchCard""
                FROM organizations
                WHERE status <> 'Inactive'
                  AND (id = @id OR ""orgId"" = @id)
                ORDER BY id
                LIMIT 1;
            ";

            var cmd = db.GetCommand(query);
            db.AddParameter(cmd, "id", DbTypes.Types.Long).Value = organizationId;

            using var reader = await db.Execute(cmd);
            if (!await reader.ReadAsync()) return null;

            return new Organization
            {
                id = ReadLong(reader, "id"),
                orgId = ReadLong(reader, "orgId"),
                locationId = ReadLong(reader, "locationId"),
                name = reader["name"]?.ToString() ?? "",
                slug = reader["slug"]?.ToString() ?? "",
            };
        }

        private static User MapUser(DbDataReader reader)
        {
            return new User
            {
                id = ReadLong(reader, "id"),
                orgId = ReadLong(reader, "orgId"),
                locationId = ReadLong(reader, "locationId"),
                name = reader["name"]?.ToString() ?? "",
                email = reader["email"]?.ToString() ?? "",
                role = reader["role"]?.ToString() ?? "",
                outlet = reader["outlet"]?.ToString() ?? "",
                permissions = reader["permissions"]?.ToString() ?? "",
                lastLogin = reader["lastLogin"]?.ToString() ?? "",
                status = reader["status"]?.ToString() ?? "",
                passwordhash = reader["passwordhash"]?.ToString() ?? "",
                language = UserLanguageSchema.Normalize(reader["language"]?.ToString()),
            };
        }

        private static long ReadLong(DbDataReader reader, string column)
        {
            var value = reader[column];
            return value == DBNull.Value ? 0 : Convert.ToInt64(value);
        }
    }
}
