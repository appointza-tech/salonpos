namespace Krios.Utils
{
  /// <summary>Authenticated caller from JWT (set by KriosAuthMiddleware).</summary>
  public class CurrentUser
  {
    public long UserId { get; set; }
    public string Role { get; set; } = "";
    public string Email { get; set; } = "";
    public long OrgId { get; set; }
    public bool IsAuthenticated => UserId > 0;

    public bool IsSuperAdmin =>
      Services.Krios.ScreenAccess.IsSuperAdminRole(Role);

    public static CurrentUser Anonymous { get; } = new();
  }

  public static class CurrentUserHttpExtensions
  {
    public const string ItemKey = "KriosCurrentUser";

    public static CurrentUser GetCurrentUser(this HttpContext? context)
    {
      if (context?.Items[ItemKey] is CurrentUser user)
        return user;
      return CurrentUser.Anonymous;
    }

    public static void SetCurrentUser(this HttpContext context, CurrentUser user)
    {
      context.Items[ItemKey] = user;
      context.Items["OrganizationId"] = user.OrgId;

      var legacy = new Models.UsersContext
      {
        id = user.UserId,
        userid = user.UserId,
        useremail = user.Email ?? "",
        username = user.Email ?? "",
        organisationid = user.OrgId,
      };
      context.Items["usercontext"] = legacy;
    }
  }
}