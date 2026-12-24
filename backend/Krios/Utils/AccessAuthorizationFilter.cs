using System.Collections;
using System.Reflection;
using Krios.Models.Krios;
using Krios.Services.Krios;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Krios.Utils
{
    /// <summary>
    /// Enforces role screen permissions and assigned-outlet scope on every API action.
    /// Menu hiding in the browser is not sufficient — these checks run on the server.
    /// </summary>
    public class AccessAuthorizationFilter : IAsyncActionFilter
    {
        private static readonly HashSet<string> SkipControllers = new(StringComparer.OrdinalIgnoreCase)
        {
            "Auth", "Public", "Safety",
        };

        private readonly UserService userService;
        private readonly RoleService roleService;
        private readonly StaffService staffService;
        private readonly AppointmentService appointmentService;

        public AccessAuthorizationFilter(
            UserService userService,
            RoleService roleService,
            StaffService staffService,
            AppointmentService appointmentService)
        {
            this.userService = userService;
            this.roleService = roleService;
            this.staffService = staffService;
            this.appointmentService = appointmentService;
        }

        public async Task OnActionExecutionAsync(ActionExecutingContext context, ActionExecutionDelegate next)
        {
            var controller = context.RouteData.Values["controller"]?.ToString() ?? "";
            var action = context.RouteData.Values["action"]?.ToString() ?? "";
            if (SkipControllers.Contains(controller))
            {
                await next();
                return;
            }

            var current = context.HttpContext.GetCurrentUser();
            if (!current.IsAuthenticated)
            {
                await next();
                return;
            }

            var profile = await LoadProfile(current);
            if (!ScreenAccess.Allows(profile, controller, action))
            {
                context.Result = new ObjectResult(new { message = "You do not have access to this." })
                {
                    StatusCode = StatusCodes.Status403Forbidden,
                };
                return;
            }

            if (ScreenAccess.ShouldClampLocation(profile, controller))
            {
                foreach (var arg in context.ActionArguments.Values)
                {
                    var requested = ReadLocation(arg);
                    if (requested > 0 && requested != profile.LocationId)
                    {
                        context.Result = new ObjectResult(new { message = "You do not have access to this outlet." })
                        {
                            StatusCode = StatusCodes.Status403Forbidden,
                        };
                        return;
                    }
                    ForceLocation(arg, profile.LocationId);
                }
            }

            HashSet<long>? customerIds = null;
            HashSet<string>? customerNames = null;
            if (ScreenAccess.NarrowsToOwnClients(profile, controller))
            {
                (customerIds, customerNames) = await RelatedCustomers(profile);
            }

            var executed = await next();
            if (executed.Result is not ObjectResult objectResult || objectResult.Value == null)
                return;

            if (ScreenAccess.ShouldClampLocation(profile, controller))
                FilterByLocation(objectResult.Value, profile.LocationId);

            if (customerIds == null)
                return;

            NarrowResult(objectResult.Value, controller, profile, customerIds, customerNames!);
        }

        private async Task<AccessProfile> LoadProfile(CurrentUser current)
        {
            if (current.IsSuperAdmin)
            {
                return new AccessProfile
                {
                    SuperAdmin = true,
                    OrgId = current.OrgId,
                    View = "all",
                    Edit = "all",
                    RoleName = "Super Admin",
                    RoleCode = "SUPER_ADMIN",
                };
            }

            var users = await userService.Select(new UserSelectReq { id = current.UserId, orgId = current.OrgId });
            var account = users.FirstOrDefault();
            if (account == null && current.UserId > 0)
            {
                // Super Admin (or moved user) may not match JWT orgId — reload by id only.
                users = await userService.Select(new UserSelectReq { id = current.UserId });
                account = users.FirstOrDefault();
            }
            var storedRole = account?.role ?? current.Role;
            if (ScreenAccess.IsSuperAdminRole(storedRole))
            {
                return new AccessProfile
                {
                    SuperAdmin = true,
                    OrgId = account?.orgId ?? current.OrgId,
                    View = "all",
                    Edit = "all",
                    RoleName = "Super Admin",
                    RoleCode = "SUPER_ADMIN",
                };
            }

            var roles = current.OrgId > 0
                ? await roleService.Select(new RoleSelectReq { orgId = current.OrgId })
                : new List<Role>();
            var grants = roles.Select(r => new RoleGrant
            {
                Name = r.name ?? "",
                Code = r.code ?? "",
                View = r.view ?? "",
                Edit = r.edit ?? "",
                Status = r.status ?? "",
            });
            var resolved = ScreenAccess.ResolvePermissions(grants, storedRole);
            long staffId = 0;
            if (string.Equals(resolved.roleCode, "STYLIST", StringComparison.OrdinalIgnoreCase) && current.OrgId > 0)
            {
                var staff = await staffService.Select(new StaffSelectReq { orgId = current.OrgId });
                var email = (account?.email ?? current.Email ?? "").Trim();
                var name = (account?.name ?? "").Trim();
                var me = staff.FirstOrDefault(s => email.Length > 0 && string.Equals(s.email?.Trim(), email, StringComparison.OrdinalIgnoreCase))
                    ?? staff.FirstOrDefault(s => name.Length > 0 && string.Equals(s.name?.Trim(), name, StringComparison.OrdinalIgnoreCase));
                staffId = me?.id ?? 0;
            }

            return new AccessProfile
            {
                SuperAdmin = ScreenAccess.IsSuperAdminRole(resolved.roleCode),
                OrgId = current.OrgId,
                LocationId = account?.locationId ?? 0,
                StaffId = staffId,
                IsStylist = string.Equals(resolved.roleCode, "STYLIST", StringComparison.OrdinalIgnoreCase),
                View = resolved.view,
                Edit = resolved.edit,
                RoleName = resolved.roleName,
                RoleCode = resolved.roleCode,
            };
        }

        private async Task<(HashSet<long> ids, HashSet<string> names)> RelatedCustomers(AccessProfile profile)
        {
            var ids = new HashSet<long>();
            var names = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var appts = await appointmentService.Select(new AppointmentSelectReq
            {
                orgId = profile.OrgId,
                locationId = profile.LocationId,
                fillServiceNames = false,
            });
            foreach (var appt in appts)
            {
                if (appt.staffId != profile.StaffId) continue;
                if (appt.customerId > 0) ids.Add(appt.customerId);
                var name = (appt.customer ?? "").Trim();
                if (name.Length > 0) names.Add(name);
            }
            return (ids, names);
        }

        private static long ReadLocation(object? argument)
        {
            if (argument == null) return 0;
            var itemProp = argument.GetType().GetProperty("item", BindingFlags.Public | BindingFlags.Instance);
            var item = itemProp?.GetValue(argument) ?? argument;
            return ReadLong(item, "locationId");
        }

        private static void ForceLocation(object? argument, long locationId)
        {
            if (argument == null || locationId <= 0) return;
            var itemProp = argument.GetType().GetProperty("item", BindingFlags.Public | BindingFlags.Instance);
            var item = itemProp?.GetValue(argument) ?? argument;
            var prop = item.GetType().GetProperty("locationId", BindingFlags.Public | BindingFlags.Instance | BindingFlags.IgnoreCase);
            if (prop != null && prop.CanWrite && prop.PropertyType == typeof(long))
                prop.SetValue(item, locationId);
        }

        private static void FilterByLocation(object value, long locationId)
        {
            if (locationId <= 0) return;
            var itemProp = value.GetType().GetProperty("item", BindingFlags.Public | BindingFlags.Instance);
            if (itemProp == null || !itemProp.CanWrite) return;
            var item = itemProp.GetValue(value);
            if (item == null) return;

            if (item is IList list)
            {
                if (!list.GetType().IsGenericType) return;
                var elementType = list.GetType().GetGenericArguments()[0];
                var filtered = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(elementType))!;
                foreach (var row in list)
                {
                    if (row == null) continue;
                    var rowLoc = ReadLong(row, "locationId");
                    if (rowLoc <= 0 || rowLoc == locationId)
                        filtered.Add(row);
                }
                itemProp.SetValue(value, filtered);
                return;
            }

            var singleLoc = ReadLong(item, "locationId");
            if (singleLoc > 0 && singleLoc != locationId)
                itemProp.SetValue(value, null);
        }

        private static void NarrowResult(object value, string controller, AccessProfile profile, HashSet<long> customerIds, HashSet<string> customerNames)
        {
            var itemProp = value.GetType().GetProperty("item", BindingFlags.Public | BindingFlags.Instance);
            if (itemProp == null || !itemProp.CanWrite) return;
            var item = itemProp.GetValue(value);
            if (item is not IList list || list.Count == 0) return;
            if (list.GetType().IsGenericType == false) return;

            var elementType = list.GetType().GetGenericArguments()[0];
            var filtered = (IList)Activator.CreateInstance(typeof(List<>).MakeGenericType(elementType))!;
            foreach (var row in list)
            {
                if (row != null && Visible(controller, row, profile, customerIds, customerNames))
                    filtered.Add(row);
            }
            itemProp.SetValue(value, filtered);
        }

        private static bool Visible(string controller, object row, AccessProfile profile, HashSet<long> customerIds, HashSet<string> customerNames)
        {
            var staffId = ReadLong(row, "staffId");
            var customerId = ReadLong(row, "customerId");
            var id = ReadLong(row, "id");
            var customerName = ReadString(row, "customer");
            var name = ReadString(row, "name");

            if (controller.Equals("Staff", StringComparison.OrdinalIgnoreCase))
                return ScreenAccess.StylistCanSeeStaffRow(id, profile.StaffId);
            if (controller.Equals("Customer", StringComparison.OrdinalIgnoreCase))
                return ScreenAccess.StylistCanSeeCustomer(id, name, customerIds, customerNames);
            if (controller.Equals("Appointment", StringComparison.OrdinalIgnoreCase)
                || controller.Equals("Shift", StringComparison.OrdinalIgnoreCase)
                || controller.Equals("Attendance", StringComparison.OrdinalIgnoreCase)
                || controller.Equals("Leave", StringComparison.OrdinalIgnoreCase)
                || controller.Equals("Payroll", StringComparison.OrdinalIgnoreCase)
                || controller.Equals("Commission", StringComparison.OrdinalIgnoreCase))
                return staffId == profile.StaffId;
            if (customerId > 0 || !string.IsNullOrWhiteSpace(customerName))
                return ScreenAccess.StylistCanSeeCustomer(customerId, customerName, customerIds, customerNames);
            return false;
        }

        private static long ReadLong(object row, string prop)
        {
            var p = row.GetType().GetProperty(prop, BindingFlags.Public | BindingFlags.Instance | BindingFlags.IgnoreCase);
            if (p == null) return 0;
            var value = p.GetValue(row);
            if (value == null) return 0;
            return value is long l ? l : long.TryParse(value.ToString(), out var n) ? n : 0;
        }

        private static string ReadString(object row, string prop)
        {
            var p = row.GetType().GetProperty(prop, BindingFlags.Public | BindingFlags.Instance | BindingFlags.IgnoreCase);
            return p?.GetValue(row)?.ToString() ?? "";
        }
    }
}
