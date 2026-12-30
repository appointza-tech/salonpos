namespace Krios.Services.Krios
{
    /// <summary>Who must send expenses for approval, and who may approve them.</summary>
    public static class ExpenseApproval
    {
        public static bool NeedsApproval(string? role)
        {
            var value = (role ?? "").Trim();
            return value.Equals("Outlet Manager", StringComparison.OrdinalIgnoreCase)
                || value.Equals("Receptionist", StringComparison.OrdinalIgnoreCase);
        }

        public static bool IsOwnerOrAdmin(string? role)
        {
            var value = (role ?? "").Trim();
            return value.Equals("Owner", StringComparison.OrdinalIgnoreCase)
                || value.Equals("Admin", StringComparison.OrdinalIgnoreCase)
                || value.Equals("ADMIN", StringComparison.OrdinalIgnoreCase)
                || ScreenAccess.IsSuperAdminRole(value);
        }

        public static bool CanDecide(long actorId, string? actorRole, long creatorId, long creatorApproverId)
        {
            if (actorId <= 0) return false;
            if (IsOwnerOrAdmin(actorRole)) return true;
            if (creatorId > 0 && actorId == creatorId) return false;
            return creatorApproverId > 0 && actorId == creatorApproverId;
        }
    }
}
