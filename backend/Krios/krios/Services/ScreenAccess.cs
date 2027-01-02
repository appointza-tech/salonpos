namespace Krios.Services.Krios
{
    public sealed class RoleGrant
    {
        public string Name { get; init; } = "";
        public string Code { get; init; } = "";
        public string View { get; init; } = "";
        public string Edit { get; init; } = "";
        public string Status { get; init; } = "";
    }

    public sealed class AccessProfile
    {
        public bool SuperAdmin { get; init; }
        public long OrgId { get; init; }
        public long LocationId { get; init; }
        public long StaffId { get; init; }
        public bool IsStylist { get; init; }
        public string View { get; init; } = "";
        public string Edit { get; init; } = "";
        public string RoleName { get; init; } = "";
        public string RoleCode { get; init; } = "";

        public bool AllOutlets =>
            SuperAdmin || string.Equals((View ?? "").Trim(), "all", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>
    /// Role screen permissions and outlet clamp. Pure so it can be unit-tested without a database.
    /// Owner (view "all") may use every outlet. Anyone else with an assigned locationId is clamped to it.
    /// </summary>
    public static class ScreenAccess
    {
        public static readonly string[] ReceptionistPaths =
        {
            "/dashboard", "/front-desk", "/customers", "/appointments", "/pos", "/invoices", "/walk-in", "/services", "/feedback", "/expenses",
        };

        public static readonly string[] StylistPaths =
        {
            "/dashboard", "/front-desk", "/appointments", "/customers", "/services", "/feedback", "/shifts", "/attendance", "/leaves", "/commissions",
        };

        public static readonly string[] OutletManagerPaths =
        {
            "/dashboard", "/front-desk", "/customers", "/appointments", "/pos", "/invoices", "/walk-in", "/services", "/feedback",
            "/memberships", "/growth", "/loyalty", "/offers", "/coupons", "/prize-wheel", "/campaigns", "/inventory", "/vendors", "/expenses", "/reports", "/setup",
        };

        /// <summary>Controllers any signed-in org member may read (shell, outlet list). Writes still need a screen.</summary>
        private static readonly HashSet<string> ShellReadControllers = new(StringComparer.OrdinalIgnoreCase)
        {
            "Organization", "Location", "Franchise", "ReferenceValue", "Asset",
        };

        /// <summary>Read is allowed when the caller can view any of these screens.</summary>
        private static readonly Dictionary<string, string[]> ReadScreens = new(StringComparer.OrdinalIgnoreCase)
        {
            ["Customer"] = new[] { "/customers", "/pos", "/appointments", "/dashboard", "/growth" },
            ["Invoice"] = new[] { "/invoices", "/pos", "/reports", "/dashboard" },
            ["Appointment"] = new[] { "/appointments", "/pos", "/front-desk", "/dashboard" },
            ["User"] = new[] { "/users" },
            ["Role"] = new[] { "/roles", "/users" },
            ["Payroll"] = new[] { "/payroll" },
            ["Commission"] = new[] { "/commissions", "/reports", "/payroll" },
            ["Expense"] = new[] { "/expenses", "/reports" },
            ["Report"] = new[] { "/reports" },
            ["Vendor"] = new[] { "/vendors", "/expenses", "/inventory" },
            ["Inventory"] = new[] { "/inventory", "/pos" },
            ["StockMovement"] = new[] { "/inventory", "/pos" },
            ["Service"] = new[] { "/services", "/pos", "/appointments" },
            ["ServiceProduct"] = new[] { "/services", "/pos", "/inventory" },
            ["Staff"] = new[] { "/staff", "/appointments", "/pos", "/shifts", "/attendance", "/leaves", "/payroll", "/commissions" },
            ["Shift"] = new[] { "/shifts", "/attendance", "/appointments" },
            ["Attendance"] = new[] { "/attendance" },
            ["Leave"] = new[] { "/leaves", "/attendance" },
            ["Feedback"] = new[] { "/feedback", "/dashboard" },
            ["GoogleReview"] = new[] { "/feedback" },
            ["Loyalty"] = new[] { "/loyalty", "/settings", "/pos" },
            ["LoyaltyTransaction"] = new[] { "/loyalty", "/pos", "/customers" },
            ["Membership"] = new[] { "/memberships", "/pos" },
            ["MembershipPlan"] = new[] { "/memberships", "/pos" },
            ["MembershipUsage"] = new[] { "/memberships", "/pos" },
            ["Coupon"] = new[] { "/coupons", "/pos" },
            ["Voucher"] = new[] { "/coupons", "/pos" },
            ["Campaign"] = new[] { "/campaigns" },
            ["QrOffer"] = new[] { "/offers", "/pos" },
            ["QrOfferRedemption"] = new[] { "/offers", "/pos" },
            ["QrCheckin"] = new[] { "/loyalty", "/walk-in", "/dashboard" },
            ["WheelSegment"] = new[] { "/prize-wheel", "/walk-in" },
            ["WheelSpin"] = new[] { "/prize-wheel", "/pos", "/walk-in" },
            ["ScratchPrize"] = new[] { "/prize-wheel", "/walk-in" },
            ["ScratchPlay"] = new[] { "/prize-wheel", "/pos", "/walk-in" },
            ["PartnerCoupon"] = new[] { "/loyalty", "/pos" },
            ["Partnership"] = new[] { "/loyalty" },
            ["BrandApp"] = new[] { "/brand-apps" },
            ["Organization"] = new[] { "/settings" },
            ["Location"] = new[] { "/settings", "/franchises" },
            ["Franchise"] = new[] { "/franchises" },
            ["ReferenceValue"] = new[] { "/settings" },
            ["Asset"] = new[] { "/settings" },
        };

        private static readonly HashSet<string> ReadActions = new(StringComparer.OrdinalIgnoreCase)
        {
            "Select", "Get", "Entity", "Quote", "Remaining", "CheckAvailability", "ValidateAtPos",
            "LookupAtPos", "LookupProfileOnly", "LoyaltySummary", "ValidateWalkInCode",
            "PlaceDetails",
            "Frequent",
        };

        private static readonly HashSet<string> ClampControllers = new(StringComparer.OrdinalIgnoreCase)
        {
            "Invoice", "Appointment", "Staff", "Service", "Shift", "Attendance", "Leave",
            "Payroll", "Commission", "Expense", "Report", "Feedback", "QrCheckin", "User", "Membership", "MembershipUsage",
            "Customer", "Inventory", "StockMovement", "ServiceProduct", "Vendor",
            "LoyaltyTransaction", "Coupon", "Voucher", "Campaign",
        };

        private static readonly HashSet<string> StylistNarrowControllers = new(StringComparer.OrdinalIgnoreCase)
        {
            "Customer", "Invoice", "Appointment", "LoyaltyTransaction", "Membership", "MembershipUsage", "Commission", "Shift", "Attendance", "Leave", "Payroll",
        };

        public static bool IsReadAction(string? action)
        {
            if (string.IsNullOrWhiteSpace(action)) return false;
            if (ReadActions.Contains(action)) return true;
            return action.StartsWith("Get", StringComparison.OrdinalIgnoreCase)
                || action.StartsWith("List", StringComparison.OrdinalIgnoreCase)
                || action.StartsWith("Lookup", StringComparison.OrdinalIgnoreCase);
        }

        public static bool Allows(AccessProfile profile, string? controller, string? action)
        {
            if (profile.SuperAdmin) return true;
            if (string.IsNullOrWhiteSpace(controller)) return false;
            var read = IsReadAction(action);
            if (read && ShellReadControllers.Contains(controller) && IsReadAction(action))
                return true;
            // Any signed-in member may read role rows so the workspace can refresh permissions.
            if (read && string.Equals(controller, "Role", StringComparison.OrdinalIgnoreCase))
                return true;
            // Any signed-in user may read login history; the service returns only their rows unless they are Owner/Admin.
            if (read && string.Equals(controller, "LoginHistory", StringComparison.OrdinalIgnoreCase))
                return true;
            if (!ReadScreens.TryGetValue(controller, out var screens))
                return false;
            var granted = Split(read ? profile.View : profile.Edit);
            if (granted == null) return true;
            return screens.Any(screen => HasPath(granted, screen));
        }

        public static bool ShouldClampLocation(AccessProfile profile, string? controller)
        {
            if (profile.SuperAdmin || profile.AllOutlets) return false;
            if (profile.LocationId <= 0) return false;
            return !string.IsNullOrWhiteSpace(controller) && ClampControllers.Contains(controller);
        }

        public static bool NarrowsToOwnClients(AccessProfile profile, string? controller)
        {
            return profile.IsStylist
                && profile.StaffId > 0
                && !string.IsNullOrWhiteSpace(controller)
                && StylistNarrowControllers.Contains(controller);
        }

        public static (string view, string edit, string roleName, string roleCode) ResolvePermissions(
            IEnumerable<RoleGrant> roles,
            string? storedRole)
        {
            var stored = (storedRole ?? "").Trim();
            // Platform owner — never remap through org role rows.
            if (IsSuperAdminRole(stored))
                return ("all", "all", "Super Admin", "SUPER_ADMIN");

            var active = (roles ?? Array.Empty<RoleGrant>())
                .Where(r => !string.Equals(r.Status, "Inactive", StringComparison.OrdinalIgnoreCase))
                .ToList();
            if (stored.Length > 0)
            {
                var named = active.FirstOrDefault(r => string.Equals(r.Name, stored, StringComparison.OrdinalIgnoreCase));
                if (named != null)
                {
                    var view = NormalizeGrant(named.View);
                    var edit = NormalizeGrant(named.Edit);
                    if (string.Equals(named.Name, "Receptionist", StringComparison.OrdinalIgnoreCase))
                    {
                        view = EnsurePath(view, "/expenses");
                        edit = EnsurePath(edit, "/expenses");
                    }
                    return (view, edit, named.Name, NormalizeCode(named.Code));
                }

                var coded = active
                    .Where(r => string.Equals(r.Code, stored, StringComparison.OrdinalIgnoreCase))
                    .GroupBy(r => r.Name.Trim(), StringComparer.OrdinalIgnoreCase)
                    .Select(g => g.First())
                    .ToList();
                if (coded.Count == 1)
                    return (NormalizeGrant(coded[0].View), NormalizeGrant(coded[0].Edit), coded[0].Name, NormalizeCode(coded[0].Code));
                if (coded.Count > 1)
                {
                    var view = Intersect(coded.Select(r => r.View));
                    var edit = Intersect(coded.Select(r => r.Edit));
                    return (view, edit, "", NormalizeCode(stored));
                }
            }

            var code = NormalizeCode(stored);
            var (viewFallback, editFallback) = Fallback(code, stored);
            return (viewFallback, editFallback, stored.Equals("Receptionist", StringComparison.OrdinalIgnoreCase) ? "Receptionist" : "", code);
        }

        public static string FirstAllowedPath(string? view)
        {
            var raw = (view ?? "").Trim();
            if (raw.Equals("all", StringComparison.OrdinalIgnoreCase) || raw.Length == 0)
                return "/dashboard";
            var paths = raw.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (paths.Any(p => p == "/dashboard"))
                return "/dashboard";
            return paths.Length > 0 ? paths[0] : "/dashboard";
        }

        public static bool IsSuperAdminRole(string? role)
        {
            var code = NormalizeCode(role);
            return string.Equals(code, "SUPER_ADMIN", StringComparison.OrdinalIgnoreCase)
                || string.Equals(code, "SUPERADMIN", StringComparison.OrdinalIgnoreCase);
        }

        public static string NormalizeCode(string? role)
        {
            var raw = (role ?? "").Trim();
            if (raw.Equals("Owner", StringComparison.OrdinalIgnoreCase) || raw.Equals("ADMIN", StringComparison.OrdinalIgnoreCase))
                return "ADMIN";
            if (raw.Equals("Stylist", StringComparison.OrdinalIgnoreCase) || raw.Equals("STYLIST", StringComparison.OrdinalIgnoreCase))
                return "STYLIST";
            if (raw.Equals("SUPER_ADMIN", StringComparison.OrdinalIgnoreCase)
                || raw.Equals("SUPERADMIN", StringComparison.OrdinalIgnoreCase)
                || raw.Equals("Super Admin", StringComparison.OrdinalIgnoreCase)
                || raw.Equals("SuperAdmin", StringComparison.OrdinalIgnoreCase))
                return "SUPER_ADMIN";
            if (raw.Equals("Outlet Manager", StringComparison.OrdinalIgnoreCase))
                return "STAFF";
            if (raw.Equals("Receptionist", StringComparison.OrdinalIgnoreCase) || raw.Equals("STAFF", StringComparison.OrdinalIgnoreCase))
                return "STAFF";
            return raw.ToUpperInvariant().Replace(' ', '_');
        }

        public static bool StylistCanSeeCustomer(long customerId, string? customerName, ISet<long> customerIds, ISet<string> customerNames)
        {
            if (customerId > 0 && customerIds.Contains(customerId)) return true;
            var name = (customerName ?? "").Trim();
            return name.Length > 0 && customerNames.Contains(name);
        }

        public static bool StylistCanSeeStaffRow(long staffId, long myStaffId) => myStaffId > 0 && staffId == myStaffId;

        private static (string view, string edit) Fallback(string code, string? stored = null)
        {
            if (code == "SUPER_ADMIN" || code == "ADMIN") return ("all", "all");
            if (code == "STYLIST")
            {
                var paths = string.Join(",", StylistPaths);
                return (paths, "/appointments");
            }
            if (code == "STAFF")
            {
                // Named Receptionist without role rows must not inherit Outlet Manager screens.
                if (string.Equals(stored, "Receptionist", StringComparison.OrdinalIgnoreCase))
                {
                    var desk = string.Join(",", ReceptionistPaths);
                    return (desk, desk);
                }
                var paths = string.Join(",", OutletManagerPaths);
                return (paths, paths);
            }
            return ("", "");
        }

        private static string NormalizeGrant(string? value)
        {
            var s = (value ?? "").Trim();
            return s.Length == 0 ? "" : s;
        }

        private static string EnsurePath(string grant, string path)
        {
            if (string.Equals(grant, "all", StringComparison.OrdinalIgnoreCase)) return grant;
            var paths = grant.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
            if (paths.Any(p => string.Equals(p, path, StringComparison.OrdinalIgnoreCase))) return grant;
            return string.IsNullOrWhiteSpace(grant) ? path : grant + "," + path;
        }

        private static string Intersect(IEnumerable<string> grants)
        {
            HashSet<string>? acc = null;
            var any = false;
            foreach (var grant in grants)
            {
                any = true;
                var paths = Split(grant);
                if (paths == null)
                    continue;
                if (acc == null)
                {
                    acc = paths;
                    continue;
                }
                acc.IntersectWith(paths);
            }
            if (!any) return "";
            if (acc == null) return "all";
            return string.Join(",", acc.OrderBy(p => p, StringComparer.Ordinal));
        }

        /// <summary>null means every path. Empty set means no paths.</summary>
        private static HashSet<string>? Split(string? value)
        {
            var s = (value ?? "").Trim();
            if (s.Equals("all", StringComparison.OrdinalIgnoreCase)) return null;
            if (s.Length == 0) return new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            return new HashSet<string>(
                s.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries),
                StringComparer.OrdinalIgnoreCase);
        }

        private static bool HasPath(HashSet<string>? granted, string screen)
        {
            if (granted == null) return true;
            foreach (var allowed in granted)
            {
                if (screen.Equals(allowed, StringComparison.OrdinalIgnoreCase)) return true;
                if (screen.StartsWith(allowed + "/", StringComparison.OrdinalIgnoreCase)) return true;
            }
            return false;
        }
    }
}
